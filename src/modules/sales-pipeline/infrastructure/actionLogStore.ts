import type { Queryable } from "../../shared/db";
import {
  LEGACY_BULK_GAP_MS,
  type ActionLogEntry,
  type ActionLogFilter,
  type ActionLogStore,
  type ActionResult,
  type ActionType,
  type TargetType,
} from "../application";

/** İşlem günlüğü (migration 0021 `user_action_logs`; 0027 hedef + sonuç, yalnız ekleme). */
interface Row extends Record<string, unknown> {
  id: string;
  occurred_at: Date | string;
  actor_user_id: string;
  action: string;
  lead_id: string | null;
  lead_name: string;
  target_type: string;
  target_id: string | null;
  target_label: string;
  result: string;
  details: unknown;
}

const date = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));

function detailsOf(v: unknown): Record<string, unknown> {
  let parsed = v;
  if (typeof v === "string") {
    try {
      parsed = JSON.parse(v) as unknown;
    } catch {
      return {};
    }
  }
  return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

const fromRow = (r: Row): ActionLogEntry => ({
  id: r.id,
  occurredAt: date(r.occurred_at),
  actorUserId: r.actor_user_id,
  action: r.action as ActionType,
  leadId: r.lead_id,
  leadName: r.lead_name,
  targetType: r.target_type as TargetType,
  targetId: r.target_id,
  targetLabel: r.target_label,
  result: r.result as ActionResult,
  details: detailsOf(r.details),
});

const COL_NAMES = [
  "id",
  "occurred_at",
  "actor_user_id",
  "action",
  "lead_id",
  "lead_name",
  "target_type",
  "target_id",
  "target_label",
  "result",
  "details",
];
const COLS = COL_NAMES.join(", ");
const L_COLS = COL_NAMES.map((c) => `l.${c}`).join(", ");
/** LIKE joker karakterleri aranan metinde düz karakterdir. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => "\\" + c);

/**
 * Toplu işlem satırları ve ait oldukları işlem (`grp`). Numaralı kayıtta kişi + `batchId`; numarasız ilk kayıtlarda
 * aynı kişinin aynı işlem ve hedefte kısa arayla yazdıkları. Tablo değiştirilemediği için eşleme okurken yapılır.
 */
const BULK_CTE = `
  bulk_src AS (
    SELECT id, occurred_at, actor_user_id, action, target_id,
           details->>'batchId' AS batch, coalesce(details->>'to', '') AS dest
      FROM user_action_logs WHERE details->>'bulk' = 'true'
  ), bulk_gap AS (
    SELECT *, CASE WHEN occurred_at - lag(occurred_at) OVER w <= interval '${LEGACY_BULK_GAP_MS} milliseconds'
                   THEN 0 ELSE 1 END AS fresh
      FROM bulk_src WINDOW w AS (PARTITION BY actor_user_id, action, dest, batch ORDER BY occurred_at, id)
  ), bulk AS (
    SELECT id, action, target_id, actor_user_id || '|' ||
           coalesce(batch, concat_ws('|', action, dest, sum(fresh) OVER w)) AS grp
      FROM bulk_gap WINDOW w AS (PARTITION BY actor_user_id, action, dest, batch ORDER BY occurred_at, id)
  )`;

/** Süzgecin koşulları (`l` = user_action_logs); `before` ayrı eklenir. */
function conditions(f: ActionLogFilter, p: (v: unknown) => string): string[] {
  const where: string[] = [];
  if (f.actorUserId) where.push(`l.actor_user_id = ${p(f.actorUserId)}`);
  if (f.actions?.length) where.push(`l.action IN (${f.actions.map((a) => p(a)).join(",")})`);
  if (f.targetType) where.push(`l.target_type = ${p(f.targetType)}`);
  if (f.targetId) where.push(`l.target_id = ${p(f.targetId)}`);
  if (f.search) where.push(`lower(l.target_label) LIKE ${p(`%${likeEscape(f.search.toLowerCase())}%`)}`);
  if (f.result) where.push(`l.result = ${p(f.result)}`);
  if (f.from) where.push(`l.occurred_at >= ${p(f.from)}`);
  if (f.to) where.push(`l.occurred_at < ${p(f.to)}`);
  return where;
}
const whereSql = (where: readonly string[]) => (where.length ? ` WHERE ${where.join(" AND ")}` : "");

export function pgActionLogStore(q: Queryable): ActionLogStore {
  return {
    async insert(e) {
      await q.query(`INSERT INTO user_action_logs (${COLS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)`, [
        e.id,
        e.occurredAt,
        e.actorUserId,
        e.action,
        e.leadId,
        e.leadName,
        e.targetType,
        e.targetId,
        e.targetLabel,
        e.result,
        JSON.stringify(e.details),
      ]);
    },
    async list(f) {
      const params: unknown[] = [];
      const p = (v: unknown) => {
        params.push(v);
        return `$${params.length}`;
      };
      const filter = conditions(f, p);
      const page = f.before ? [`(l.occurred_at, l.id) < (${p(f.before.at)}, ${p(f.before.id)}::uuid)`] : [];
      const tail = ` ORDER BY l.occurred_at DESC, l.id DESC LIMIT ${p(f.limit)}`;
      if (!f.grouped) {
        const sql = `SELECT ${L_COLS} FROM user_action_logs l${whereSql([...filter, ...page])}${tail}`;
        return (await q.query<Row>(sql, params)).map(fromRow);
      }
      // Temsilci satır sayfadan bağımsız seçilir: işlemin kalan lead'leri sonraki sayfada yeniden satır olmaz.
      // Aşamayla birlikte yazılan müşteri durumu satırı, süzgeç yalnız onu istemedikçe temsilci olmaz.
      const sql = `WITH ${BULK_CTE}, heads AS (
          SELECT DISTINCT ON (b.grp) l.id, b.grp, l.action
            FROM user_action_logs l JOIN bulk b ON b.id = l.id${whereSql(filter)}
           ORDER BY b.grp, (l.action = 'lead.status_changed'), l.occurred_at DESC, l.id DESC
        ), totals AS (
          SELECT h.id, count(DISTINCT b.target_id)::int AS bulk_total
            FROM heads h JOIN bulk b ON b.grp = h.grp AND b.action = h.action GROUP BY h.id
        )
        SELECT ${L_COLS}, t.bulk_total FROM user_action_logs l LEFT JOIN totals t ON t.id = l.id
        ${whereSql([...filter, ...page, "(t.id IS NOT NULL OR l.details->>'bulk' IS DISTINCT FROM 'true')"])}${tail}`;
      return (await q.query<Row & { bulk_total: number | null }>(sql, params)).map((r) => ({
        ...fromRow(r),
        ...(r.bulk_total === null ? {} : { bulkTotal: Number(r.bulk_total) }),
      }));
    },
    async bulkMembers(id) {
      const sql = `WITH ${BULK_CTE}, head AS (SELECT grp, action FROM bulk WHERE id = $1)
        SELECT DISTINCT ON (l.target_id) ${L_COLS}
          FROM head h JOIN bulk b ON b.grp = h.grp AND b.action = h.action JOIN user_action_logs l ON l.id = b.id
         ORDER BY l.target_id, l.occurred_at DESC, l.id DESC`;
      return (await q.query<Row>(sql, [id])).map(fromRow);
    },
    async bulkStageChanges(leadId) {
      const rows = await q.query<Row>(
        `SELECT ${COLS} FROM user_action_logs WHERE target_type = 'lead' AND target_id = $1
            AND action = 'stage.changed' AND details->>'bulk' = 'true'`,
        [leadId],
      );
      return rows.map(fromRow).map((e) => ({
        changeId: typeof e.details["changeId"] === "string" ? e.details["changeId"] : null,
        to: String(e.details["to"]),
        actorUserId: e.actorUserId,
        at: e.occurredAt,
      }));
    },
    async actors() {
      return (
        await q.query<{ actor_user_id: string }>(
          "SELECT DISTINCT actor_user_id FROM user_action_logs ORDER BY actor_user_id",
        )
      ).map((r) => r.actor_user_id);
    },
  };
}
