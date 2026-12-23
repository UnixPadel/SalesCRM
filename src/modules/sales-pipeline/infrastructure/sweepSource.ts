import type { Queryable } from "../../shared/db";
import type {
  DueActivityRow,
  LostLeadRow,
  NoReplyLeadRow,
  PoolLeadRow,
  SweepSource,
  UntouchedLeadRow,
} from "../application";
import { REPLY_OUTCOMES } from "../domain";

/**
 * Zamanlı bildirimlerin sorguları (application/notificationSweeps.ts). `resolveStale` dışındakiler yalnız okur;
 * `resolveStale` yalnız `user_notifications.read_at` alanını doldurur.
 */
const date = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));

/** Açık aşama, sorumlusu var, test değil, silinmemiş. */
const LIVE_LEAD =
  "l.current_stage NOT IN ('WON','LOST') AND l.assigned_user_id IS NOT NULL AND NOT l.is_test AND l.deleted_at IS NULL";

/** Kaybedildi'de, sorumlusu var, test değil, silinmemiş. */
const LOST_LEAD =
  "l.current_stage = 'LOST' AND l.assigned_user_id IS NOT NULL AND NOT l.is_test AND l.deleted_at IS NULL";

/** Kaybedildi'ye son geçişin anı. */
const LOST_AT =
  "(SELECT max(e.occurred_at) FROM lead_stage_events e WHERE e.lead_id = l.id AND e.stage_code = 'LOST' AND e.undone_at IS NULL)";

/**
 * İşi bildirilen lead (`a` iş): açık aşama ya da Kaybedildi'de ve iş Kaybedildi'den sonra planlanmış (yeniden
 * iletişim, 2026-12-07). Kaybedilmeden önce açık kalmış eski işler bildirilmez (domain `activeTasks` ile aynı).
 * Kaybedildi'den otomatik dönen lead'de de öyle: canlı Kaybedildi olayı geçmişte durur (domain `tasksAfterReturn`).
 */
const TASK_LEAD = `((${LIVE_LEAD} AND (${LOST_AT} IS NULL OR a.created_at >= ${LOST_AT})) OR (${LOST_LEAD} AND a.created_at >= ${LOST_AT}))`;

/** K8: açık planlı işi yok; varsa zincir o işin tarihine kadar durur. */
const NO_OPEN_TASK = "NOT EXISTS (SELECT 1 FROM activities p WHERE p.lead_id = l.id AND p.done_at IS NULL)";
/** K8, Kaybedildi: yalnız Kaybedildi'den sonra planlanan açık iş zinciri durdurur. */
const NO_OPEN_LOST_TASK = `NOT EXISTS (
  SELECT 1 FROM activities p WHERE p.lead_id = l.id AND p.done_at IS NULL AND p.created_at >= ${LOST_AT}
)`;

/** Son temas: temas kaydı ya da tamamlanan iş. */
const LAST_CONTACT = `greatest(
  (SELECT max(c.created_at) FROM contact_logs c WHERE c.lead_id = l.id),
  (SELECT max(a.done_at) FROM activities a WHERE a.lead_id = l.id AND a.done_at IS NOT NULL)
)`;

/** Kişinin sorumlu olarak aldığı türler (lead devredilince eskisi kapanır); `_manager` türleri lead sahibine bağlı değil. */
const OWNER_TYPES = "('activity_due','activity_overdue','hot_untouched','lead_untouched','lead_no_reply')";

/** Hiç temas yok: temas kaydı, tamamlanan iş, elle aşama değişikliği (açık planlı iş temas değildir). */
const NOT_CONTACTED = `(
  NOT EXISTS (SELECT 1 FROM contact_logs c WHERE c.lead_id = l.id)
  AND NOT EXISTS (SELECT 1 FROM activities a WHERE a.lead_id = l.id AND a.done_at IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1 FROM lead_stage_events e WHERE e.lead_id = l.id AND e.origin = 'manual' AND e.undone_at IS NULL
  )
)`;

/** Lead dönüş verdi (`isReply`): sonucu dönüş sayılan ya da "Müşteri cevap verdi" işaretli tamamlanmış temas. `$3`: sonuçlar. */
const replied = (outcomesParam: string) => `EXISTS (
  SELECT 1 FROM activities r
   WHERE r.lead_id = l.id AND r.done_at IS NOT NULL AND (r.customer_replied OR r.outcome = ANY(${outcomesParam}::text[]))
)`;

/** `n.created_at` sonrası dokunma: temas kaydı, tamamlanan iş, elle aşama değişikliği. */
const TOUCHED_AFTER_NOTIFICATION = `(
  EXISTS (SELECT 1 FROM contact_logs c WHERE c.lead_id = l.id AND c.created_at > n.created_at)
  OR EXISTS (SELECT 1 FROM activities a WHERE a.lead_id = l.id AND a.done_at > n.created_at)
  OR EXISTS (SELECT 1 FROM lead_stage_events e
              WHERE e.lead_id = l.id AND e.origin = 'manual' AND e.undone_at IS NULL AND e.occurred_at > n.created_at)
)`;

/** Canlı gelen lead: reklam formu ya da form tablosu eşitlemesi (Excel aktarımı ve elle açılan değil). */
const LIVE_SOURCE =
  "(l.source IN ('meta_form','google_form','web_form') OR (l.source = 'import' AND l.platform_lead_id LIKE 'sheet:%'))";

interface LeadCols extends Record<string, unknown> {
  lead_id: string;
  assigned_user_id: string;
  full_name: string;
  company: string;
  country: string | null;
}

export function pgSweepSource(q: Queryable): SweepSource {
  return {
    async dueActivities(after, until) {
      const rows = await q.query<
        LeadCols & { id: string; type: string; subject: string; due_at: Date | string; auto_created: boolean }
      >(
        `SELECT a.id, a.type, a.subject, a.due_at, a.auto_created,
                l.id AS lead_id, l.assigned_user_id, l.full_name, l.company, l.country
           FROM activities a JOIN leads l ON l.id = a.lead_id
          WHERE a.done_at IS NULL AND a.due_at > $1 AND a.due_at <= $2 AND ${TASK_LEAD}
          ORDER BY a.due_at, a.id`,
        [after, until],
      );
      return rows.map((r): DueActivityRow => ({
        activityId: r.id,
        activityType: r.type,
        subject: r.subject,
        dueAt: date(r.due_at),
        autoCreated: r.auto_created,
        leadId: r.lead_id,
        userId: r.assigned_user_id,
        leadName: r.full_name,
        company: r.company,
        country: r.country,
      }));
    },

    async untouchedLeads(after, until) {
      // Hiç temas edilmemiş: temas kaydı, tamamlanan iş ve elle aşama değişikliği yok (açık planlı iş temas değildir);
      // temas geçmişi bilinmeyen eski liste kaydı sayılmaz.
      const rows = await q.query<LeadCols & { created_at: Date | string }>(
        `SELECT l.id AS lead_id, l.assigned_user_id, l.full_name, l.company, l.country, l.created_at
           FROM leads l
          WHERE ${LIVE_LEAD} AND NOT l.contact_history_unknown
            AND l.created_at > $1 AND l.created_at <= $2
            AND ${NOT_CONTACTED}
          ORDER BY l.created_at, l.id`,
        [after, until],
      );
      return rows.map((r): UntouchedLeadRow => ({
        leadId: r.lead_id,
        userId: r.assigned_user_id,
        leadName: r.full_name,
        company: r.company,
        country: r.country,
        createdAt: date(r.created_at),
      }));
    },

    async noReplyLeads(after, until) {
      // Dönüş yok: `isReply` sayılan tamamlanmış temas yok. Son temas: temas kaydı ya da tamamlanan iş.
      const rows = await q.query<LeadCols & { created_at: Date | string; last_contact: Date | string | null }>(
        `SELECT l.id AS lead_id, l.assigned_user_id, l.full_name, l.company, l.country, l.created_at,
                ${LAST_CONTACT} AS last_contact
           FROM leads l
          WHERE ${LIVE_LEAD} AND NOT l.contact_history_unknown
            AND l.created_at > $1 AND l.created_at <= $2
            AND NOT ${replied("$3")} AND ${NO_OPEN_TASK}
          ORDER BY l.created_at, l.id`,
        [after, until, [...REPLY_OUTCOMES]],
      );
      return rows.map((r): NoReplyLeadRow => ({
        leadId: r.lead_id,
        userId: r.assigned_user_id,
        leadName: r.full_name,
        company: r.company,
        country: r.country,
        createdAt: date(r.created_at),
        lastContactAt: r.last_contact === null ? null : date(r.last_contact),
      }));
    },

    async lostLeads(after, until) {
      const rows = await q.query<LeadCols & { lost_at: Date | string; last_contact: Date | string | null }>(
        `SELECT * FROM (
           SELECT l.id AS lead_id, l.assigned_user_id, l.full_name, l.company, l.country,
                  ${LOST_AT} AS lost_at, ${LAST_CONTACT} AS last_contact
             FROM leads l WHERE ${LOST_LEAD} AND ${NO_OPEN_LOST_TASK}
         ) x
          WHERE x.lost_at > $1 AND x.lost_at <= $2
          ORDER BY x.lost_at, x.lead_id`,
        [after, until],
      );
      return rows.map((r): LostLeadRow => ({
        leadId: r.lead_id,
        userId: r.assigned_user_id,
        leadName: r.full_name,
        company: r.company,
        country: r.country,
        lostAt: date(r.lost_at),
        lastContactAt: r.last_contact === null ? null : date(r.last_contact),
      }));
    },

    async poolLeads(after, until) {
      const rows = await q.query<{
        lead_id: string;
        full_name: string;
        company: string;
        country: string | null;
        source: string;
        created_at: Date | string;
      }>(
        `SELECT l.id AS lead_id, l.full_name, l.company, l.country, l.source, l.created_at
           FROM leads l
          WHERE l.assigned_user_id IS NULL AND l.current_stage NOT IN ('WON','LOST')
            AND NOT l.is_test AND l.deleted_at IS NULL AND ${LIVE_SOURCE}
            AND l.created_at > $1 AND l.created_at <= $2
          ORDER BY l.created_at, l.id`,
        [after, until],
      );
      return rows.map((r): PoolLeadRow => ({
        leadId: r.lead_id,
        leadName: r.full_name,
        company: r.company,
        country: r.country,
        source: r.source,
        createdAt: date(r.created_at),
      }));
    },

    async resolveStale(now) {
      let n = 0;
      const run = async (sql: string, params: unknown[] = [now]) =>
        (n += (await q.query<{ id: string }>(sql, params)).length);
      // İş bildirimleri: iş yapıldı, ertelendi (vadesi ileri alındı), silindi; lead kazanıldı / silindi / devredildi.
      // Anahtar `tür:işId:vade` (notificationSweeps.ts).
      await run(
        `UPDATE user_notifications n SET read_at = $1
          WHERE n.read_at IS NULL AND n.created_at <= $1
            AND n.type IN ('activity_due','activity_overdue','activity_overdue_manager')
            AND NOT EXISTS (
              SELECT 1 FROM activities a JOIN leads l ON l.id = a.lead_id
               WHERE a.id::text = split_part(n.dedupe_key, ':', 2) AND a.done_at IS NULL AND a.due_at <= $1
                 AND ${TASK_LEAD}
                 AND (n.type NOT IN ${OWNER_TYPES} OR l.assigned_user_id = n.user_id)
            )
          RETURNING n.id`,
      );
      // Dönüş zinciri: lead dönüş verdi, satışçı bildirimden sonra temas etti ya da yeni tarih planladı (K8), kapandı /
      // silindi / devredildi.
      await run(
        `UPDATE user_notifications n SET read_at = $1
          WHERE n.read_at IS NULL AND n.created_at <= $1 AND n.type = 'lead_no_reply'
            AND NOT EXISTS (
              SELECT 1 FROM leads l
               WHERE l.id = n.lead_id AND ${LIVE_LEAD} AND l.assigned_user_id = n.user_id
                 AND NOT ${replied("$2")} AND ${NO_OPEN_TASK}
                 AND NOT EXISTS (SELECT 1 FROM contact_logs c WHERE c.lead_id = l.id AND c.created_at > n.created_at)
                 AND NOT EXISTS (SELECT 1 FROM activities a WHERE a.lead_id = l.id AND a.done_at > n.created_at)
            )
          RETURNING n.id`,
        [now, [...REPLY_OUTCOMES]],
      );
      // Kaybedildi zinciri: satışçı bildirimden sonra temas etti ya da yeni tarih planladı (K8), lead yeniden açıldı /
      // silindi / devredildi.
      await run(
        `UPDATE user_notifications n SET read_at = $1
          WHERE n.read_at IS NULL AND n.created_at <= $1 AND n.type = 'lead_lost_followup'
            AND NOT EXISTS (
              SELECT 1 FROM leads l
               WHERE l.id = n.lead_id AND ${LOST_LEAD} AND l.assigned_user_id = n.user_id AND ${NO_OPEN_LOST_TASK}
                 AND NOT EXISTS (SELECT 1 FROM contact_logs c WHERE c.lead_id = l.id AND c.created_at > n.created_at)
                 AND NOT EXISTS (SELECT 1 FROM activities a WHERE a.lead_id = l.id AND a.done_at > n.created_at)
            )
          RETURNING n.id`,
      );
      // Hiç temas edilmedi (yönetici): lead'e dokunuldu, kapandı / silindi.
      await run(
        `UPDATE user_notifications n SET read_at = $1
          WHERE n.read_at IS NULL AND n.created_at <= $1 AND n.type = 'lead_untouched_manager'
            AND NOT EXISTS (
              SELECT 1 FROM leads l WHERE l.id = n.lead_id AND ${LIVE_LEAD} AND NOT ${TOUCHED_AFTER_NOTIFICATION}
            )
          RETURNING n.id`,
      );
      // Eski bekleyen lead bildirimleri (artık yazılmıyor): lead'e dokunuldu, ileri tarihli iş planlandı, kapandı /
      // silindi / devredildi.
      await run(
        `UPDATE user_notifications n SET read_at = $1
          WHERE n.read_at IS NULL AND n.created_at <= $1
            AND n.type IN ('hot_untouched','hot_untouched_manager','lead_untouched')
            AND NOT EXISTS (
              SELECT 1 FROM leads l
               WHERE l.id = n.lead_id AND ${LIVE_LEAD}
                 AND (n.type NOT IN ${OWNER_TYPES} OR l.assigned_user_id = n.user_id)
                 AND NOT ${TOUCHED_AFTER_NOTIFICATION}
                 AND NOT EXISTS (SELECT 1 FROM activities p WHERE p.lead_id = l.id AND p.done_at IS NULL AND p.due_at > $1)
            )
          RETURNING n.id`,
      );
      // Havuz: lead birine atandı, kapandı ya da silindi.
      await run(
        `UPDATE user_notifications n SET read_at = $1
          WHERE n.read_at IS NULL AND n.created_at <= $1 AND n.type = 'pool_lead'
            AND NOT EXISTS (
              SELECT 1 FROM leads l
               WHERE l.id = n.lead_id AND l.assigned_user_id IS NULL AND l.current_stage NOT IN ('WON','LOST')
                 AND l.deleted_at IS NULL
            )
          RETURNING n.id`,
      );
      return n;
    },
  };
}
