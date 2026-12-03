/**
 * Bir kerelik pano düzeltmesi (2026-12-03, ADR-0017): canlı panodaki bütün lead'ler tek tek incelendi; yanlış sütunda
 * olanlar aşağıdaki listeyle taşınır. Yalnız notta geçen iletişim kendi tarihiyle kayda dönüşür (tarih yazmıyorsa
 * lead'in açılış günü, "≈"); cevap gelmediği halde "Olumsuz" girilen iletişim "Dönüş bekleniyor" olur.
 * Reklam sinyali ve bildirim üretmez, sahibi değiştirmez. İncelemeden sonra hareket görmüş ya da aşaması değişmiş
 * lead'e dokunulmaz. Geri alma: `data_checkpoints` geri yükleme noktası. Listede kişisel veri yoktur (kimliğin ilk
 * 8 hanesi).
 */
import type { Db } from "../modules/shared/db";
import { FixedClock, silentLogger, uuidGenerator, type Logger } from "../modules/shared/kernel";
import { createSalesPipeline } from "../modules/sales-pipeline/application";
import {
  DEFAULT_SUBJECTS,
  NO_CONTACT_FIELDS,
  type ActivityOutcome,
  type ActivityType,
  type StageCode,
} from "../modules/sales-pipeline/domain";
import { PgUnitOfWork } from "../modules/sales-pipeline/infrastructure";
import { captureLeads, diffSnapshots, saveCheckpoint } from "./checkpoints";
import { IMPORT_ACTOR } from "./importExcel";

/** İnceleme bittiği an; bundan sonra iletişim girilmiş ya da aşaması değişmiş lead atlanır. */
export const AUDITED_AT = new Date("2026-12-03T12:13:00Z");

interface FixContact {
  type: ActivityType;
  outcome: ActivityOutcome;
  /** Gün (YYYY-AA-GG); yoksa lead'in açılış günü, tahmini. */
  day?: string;
  note: string;
}

export interface BoardMove {
  /** Lead kimliğinin ilk 8 hanesi. */
  id: string;
  from: StageCode;
  to: StageCode;
  /** Kayda dönüşecek iletişimler (notta ya da gönderilen maillerde görülen). */
  contacts?: readonly FixContact[];
  lost?: { reason: string; note: string };
  /** true: Kaybedildi bugünün tarihiyle yazılır (gerçek günü bilinmiyor; hatırlatma zinciri bugünden başlar). */
  today?: boolean;
}

const NOTE = "Eski nottan aktarıldı.";
const mail = (day: string): FixContact => ({ type: "email", outcome: "awaiting_reply", day, note: NOTE });
const asked: FixContact = { type: "other", outcome: "awaiting_reply", note: NOTE };
const interested: FixContact = { type: "other", outcome: "reply_received", note: NOTE };
const offer = (day?: string): FixContact => ({
  type: "other",
  outcome: "proposal_sent",
  note: NOTE,
  ...(day ? { day } : {}),
});
const each = (ids: string, rest: Omit<BoardMove, "id">): BoardMove[] => ids.split(" ").map((id) => ({ id, ...rest }));
const toContacted = { from: "NEW", to: "CONTACTED" } as const;

export const BOARD_MOVES: readonly BoardMove[] = [
  // İletişim kaydı var ama "Olumsuz" girildiği için Yeni lead'de kalmış.
  ...each("029661d8 4ec22768 49dd7ea3 56f58ab2 843c8075 f9a376a2 1f4ae953 e08c7f24 43b2fb44 ac20c63d", toContacted),
  // İletişim yalnız notta yazılı.
  ...each("8b09fb5e 6cc60978 da2b9c6b 0c0c7726 9bc452a0 2a1bd0f7 4ecc826b 85148a12 2d2d1476 1758d162", {
    ...toContacted,
    contacts: [mail("2025-11-18")],
  }),
  ...each("cb96343a 77a6e808 99a99aff 34eb659a 1afe3e7e 43848e59 9ed79e00", {
    ...toContacted,
    contacts: [mail("2025-11-17")],
  }),
  ...each("a3622a0c 492fc1f8 73a69531", { ...toContacted, contacts: [mail("2025-11-13")] }),
  ...each("e2c6b2e5 08f82ff3", { ...toContacted, contacts: [mail("2025-11-12")] }),
  ...each("117b97f3 1c48a6c3 4ef5ad06 8ea5c159 538f094a 4097c6ec 1957feac", { ...toContacted, contacts: [asked] }),
  // Gönderilmiş mail kutusunda görülen mailler.
  ...each("04375808", {
    ...toContacted,
    contacts: ["2026-11-12", "2026-11-26"].map((day) => ({
      ...mail(day),
      note: "Gönderilmiş mail kutusunda görüldü.",
    })),
  }),
  // İstekli lead.
  ...each("a240e133 3aeb4b05 26839884", { from: "NEW", to: "QUALIFIED", contacts: [interested] }),
  ...each("0f67fc9d f44697c9 26b54f99 f67bb4eb", { from: "CONTACTED", to: "QUALIFIED" }),
  // Teklif gönderilmiş.
  ...each("2f232b86", { from: "NEW", to: "PROPOSAL", contacts: [offer("2025-11-14")] }),
  ...each("48ad7620 378f64d7 4099714d", { from: "NEW", to: "PROPOSAL", contacts: [offer()] }),
  ...each("4a622852", { from: "CONTACTED", to: "PROPOSAL", contacts: [offer("2026-11-26")] }),
  ...each("94ebe922 d06e67a2", { from: "CONTACTED", to: "PROPOSAL", contacts: [offer()] }),
  // Olumsuz cevap.
  ...each("a9f8a17d", {
    from: "NEW",
    to: "LOST",
    contacts: [{ type: "other", outcome: "negative", note: NOTE }],
    lost: { reason: "no_budget", note: "Görüşme bütçe uyuşmadığı için bitti (eski not)." },
    today: true,
  }),
  ...each("653857f3", {
    from: "CONTACTED",
    to: "LOST",
    lost: {
      reason: "not_interested",
      note: "Yalnız fiyat topluyor, projeyle ciddi ilgilenmiyor (23.11.2026 görüşmesi).",
    },
  }),
];

/** Cevap gelmediği halde "Olumsuz" girilmiş iletişimler: lead → beklenen kayıt sayısı. */
export const NO_ANSWER_NEGATIVES: Readonly<Record<string, number>> = {
  "029661d8": 1,
  "4ec22768": 1,
  "49dd7ea3": 1,
  "56f58ab2": 1,
  "843c8075": 1,
  f9a376a2: 1,
  "1f4ae953": 1,
  e08c7f24: 2,
  "43b2fb44": 1,
  ac20c63d: 1,
  "32f5e874": 2,
  "0f67fc9d": 1,
  "0c1a0376": 1,
  ab311d35: 1,
};

export type SkipReason = "not_found" | "ambiguous" | "stage" | "touched" | "count";

export interface PlannedMove extends BoardMove {
  leadId: string;
  createdAt: Date;
  /** Aşama değişikliğinin yazılacağı an. */
  at: Date;
}
export interface PlannedOutcomeFix {
  id: string;
  leadId: string;
  activityIds: string[];
}
export interface BoardPlan {
  moves: PlannedMove[];
  outcomes: PlannedOutcomeFix[];
  skipped: { id: string; kind: "move" | "outcome"; reason: SkipReason; detail: string }[];
}

interface LeadRow extends Record<string, unknown> {
  id: string;
  stage: StageCode;
  created_at: Date | string;
  last_event: Date | string | null;
  first_contact: Date | string | null;
  last_contact: Date | string | null;
  touched: boolean;
}

const ms = (v: Date | string | null): number => (v === null ? 0 : new Date(v).getTime());
/** Gün bilinen iletişim öğlen yazılır (İstanbul günü değişmez). */
const noon = (day: string): Date => new Date(`${day}T09:00:00Z`);
const contactAt = (c: FixContact, createdAt: Date): Date => (c.day ? noon(c.day) : createdAt);

/** Yalnız okur. */
export async function planBoardMetrics(
  db: Db,
  opts: {
    now: Date;
    moves?: readonly BoardMove[];
    outcomes?: Readonly<Record<string, number>>;
    auditedAt?: Date;
  },
): Promise<BoardPlan> {
  const moves = opts.moves ?? BOARD_MOVES;
  const outcomes = opts.outcomes ?? NO_ANSWER_NEGATIVES;
  const audited = opts.auditedAt ?? AUDITED_AT;
  const prefixes = [...new Set([...moves.map((m) => m.id), ...Object.keys(outcomes)])];
  const rows = await db.query<LeadRow>(
    `SELECT l.id, l.current_stage AS stage, l.created_at,
            (SELECT max(e.occurred_at) FROM lead_stage_events e WHERE e.lead_id = l.id AND e.undone_at IS NULL) AS last_event,
            (SELECT min(a.done_at) FROM activities a WHERE a.lead_id = l.id) AS first_contact,
            (SELECT max(a.done_at) FROM activities a WHERE a.lead_id = l.id) AS last_contact,
            ( EXISTS (SELECT 1 FROM contact_logs c WHERE c.lead_id = l.id AND c.created_at > $2)
              OR EXISTS (SELECT 1 FROM activities a WHERE a.lead_id = l.id AND a.done_at > $2)
              OR EXISTS (SELECT 1 FROM lead_stage_events e
                          WHERE e.lead_id = l.id AND (e.occurred_at > $2 OR e.undone_at > $2)) ) AS touched
       FROM leads l
      WHERE left(l.id::text, 8) = ANY($1::text[]) AND l.deleted_at IS NULL AND NOT l.is_test`,
    [prefixes, audited],
  );
  const plan: BoardPlan = { moves: [], outcomes: [], skipped: [] };
  const find = (id: string, kind: "move" | "outcome"): LeadRow | null => {
    const hit = rows.filter((r) => r.id.startsWith(id));
    if (hit.length === 1) return hit[0]!;
    plan.skipped.push({ id, kind, reason: hit.length ? "ambiguous" : "not_found", detail: String(hit.length) });
    return null;
  };
  for (const m of moves) {
    const l = find(m.id, "move");
    if (!l) continue;
    if (l.stage !== m.from) {
      plan.skipped.push({ id: m.id, kind: "move", reason: "stage", detail: `${m.from} beklendi, ${l.stage}` });
      continue;
    }
    if (l.touched) {
      plan.skipped.push({ id: m.id, kind: "move", reason: "touched", detail: "incelemeden sonra hareket var" });
      continue;
    }
    const createdAt = new Date(l.created_at);
    const added = (m.contacts ?? []).map((c) => contactAt(c, createdAt).getTime());
    // İletişim kuruldu'ya ilk iletişimin günüyle, öbür aşamalara son kanıtın günüyle geçer.
    const base =
      m.to === "CONTACTED"
        ? Math.min(...[...added, ms(l.first_contact)].filter((x) => x > 0))
        : added.length
          ? Math.max(...added)
          : ms(l.last_contact);
    const at = m.today
      ? opts.now.getTime()
      : Math.max(Number.isFinite(base) ? base : 0, ms(l.created_at), ms(l.last_event));
    plan.moves.push({ ...m, leadId: l.id, createdAt, at: new Date(Math.min(at, opts.now.getTime())) });
  }
  for (const [id, expected] of Object.entries(outcomes)) {
    const l = find(id, "outcome");
    if (!l) continue;
    const found = await db.query<{ id: string }>(
      "SELECT id FROM activities WHERE lead_id = $1 AND done_at IS NOT NULL AND outcome = 'negative' ORDER BY done_at, id",
      [l.id],
    );
    if (found.length !== expected) {
      plan.skipped.push({ id, kind: "outcome", reason: "count", detail: `${expected} beklendi, ${found.length}` });
      continue;
    }
    plan.outcomes.push({ id, leadId: l.id, activityIds: found.map((f) => f.id) });
  }
  return plan;
}

export interface BoardMetricsResult {
  moved: number;
  contacts: number;
  outcomes: number;
  failed: { id: string; code: string }[];
  checkpointId: string;
}

/** Yazar ve geri yükleme noktası açar. Yeniden çalışırsa taşınan lead artık aday değildir. */
export async function applyBoardMetrics(
  db: Db,
  plan: BoardPlan,
  opts: { now: Date; logger?: Logger },
): Promise<BoardMetricsResult> {
  const clock = new FixedClock(opts.now);
  const uow = new PgUnitOfWork(db, uuidGenerator);
  const sp = createSalesPipeline({
    uow,
    clock,
    ids: uuidGenerator,
    platforms: { enabledProviders: () => [] },
    events: { publish: async () => {} },
    logger: opts.logger ?? silentLogger,
    undoWindowMs: 0,
  });
  const ids = [...new Set([...plan.moves.map((m) => m.leadId), ...plan.outcomes.map((o) => o.leadId)])];
  const before = await captureLeads(db, ids);
  const out: BoardMetricsResult = { moved: 0, contacts: 0, outcomes: 0, failed: [], checkpointId: "" };
  let error: unknown = null;
  try {
    for (const o of plan.outcomes) {
      const done = await db.query<{ id: string }>(
        `UPDATE activities SET outcome = 'awaiting_reply', updated_at = $2
          WHERE id = ANY($1::uuid[]) AND outcome = 'negative' RETURNING id`,
        [o.activityIds, opts.now],
      );
      out.outcomes += done.length;
    }
    for (const m of plan.moves) {
      clock.set(m.at);
      const r = await sp.changeLeadStage.execute({
        leadId: m.leadId,
        target: m.to,
        ...(m.lost ? { lostReasonCode: m.lost.reason, lostNote: m.lost.note } : {}),
        noPlatformEvents: true,
        actor: IMPORT_ACTOR,
      });
      if (!r.ok) {
        out.failed.push({ id: m.id, code: r.error.code });
        continue;
      }
      out.moved++;
      for (const [i, c] of (m.contacts ?? []).entries()) {
        const at = contactAt(c, m.createdAt);
        const legacyId = `board-fix-20261203:${m.leadId}:${i}`;
        out.contacts += await uow.run(async (repos) => {
          if (await repos.activities.findByLegacyId(legacyId)) return 0;
          await repos.activities.insert({
            id: uuidGenerator.next(),
            leadId: m.leadId,
            type: c.type,
            subject: DEFAULT_SUBJECTS[c.type],
            dueAt: at,
            doneAt: at,
            notes: "",
            autoCreated: false,
            createdByChangeId: null,
            createdByUserId: IMPORT_ACTOR.userId,
            legacyId,
            ...NO_CONTACT_FIELDS,
            outcome: c.outcome,
            resultNote: c.note,
            doneByUserId: r.value.lead.assignedUserId,
            dateEstimated: !c.day,
            createdAt: opts.now,
            updatedAt: opts.now,
          });
          return 1;
        });
      }
    }
  } catch (e) {
    error = e;
  }
  const cp = await saveCheckpoint(db, {
    label: "Pano düzeltmesi: yanlış sütundaki lead'ler",
    source: "excel_sync",
    createdBy: IMPORT_ACTOR.userId,
    createdAt: opts.now,
    leadIds: ids,
    ops: diffSnapshots(before, await captureLeads(db, ids)),
    extra: {
      moved: out.moved,
      contacts: out.contacts,
      outcomes: out.outcomes,
      ...(error ? { error: String((error as Error).message ?? error) } : {}),
    },
  });
  out.checkpointId = cp.id;
  if (error) throw Object.assign(new Error(`Yarıda kaldı; geri yükleme noktası ${cp.id}`), { cause: error });
  return out;
}
