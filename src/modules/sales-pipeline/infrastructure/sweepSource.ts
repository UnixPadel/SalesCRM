import type { Queryable } from "../../shared/db";
import type { DueActivityRow, IdleHotLeadRow, PoolLeadRow, SweepSource, UntouchedLeadRow } from "../application";

/**
 * Zamanlı bildirimlerin sorguları (application/notificationSweeps.ts). `resolveStale` dışındakiler yalnız okur;
 * `resolveStale` yalnız `user_notifications.read_at` alanını doldurur.
 */
const date = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));

/** Açık aşama, sorumlusu var, test değil, silinmemiş. */
const LIVE_LEAD =
  "l.current_stage NOT IN ('WON','LOST') AND l.assigned_user_id IS NOT NULL AND NOT l.is_test AND l.deleted_at IS NULL";

/** Kişinin sorumlu olarak aldığı türler (lead devredilince eskisi kapanır); `_manager` türleri lead sahibine bağlı değil. */
const OWNER_TYPES = "('activity_due','activity_overdue','hot_untouched','lead_untouched')";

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
          WHERE a.done_at IS NULL AND a.due_at > $1 AND a.due_at <= $2 AND ${LIVE_LEAD}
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

    async idleHotLeads(after, until, now) {
      // Son dokunma: temas kaydı, tamamlanan iş, elle aşama değişikliği; hiçbiri yoksa lead'in açılışı.
      // `greatest` NULL'ları yok sayar. İleri tarihli açık işi olan lead planlıdır, bekliyor sayılmaz.
      const rows = await q.query<LeadCols & { last_touch: Date | string }>(
        `SELECT l.id AS lead_id, l.assigned_user_id, l.full_name, l.company, l.country, t.last_touch
           FROM leads l
          CROSS JOIN LATERAL (
            SELECT greatest(
              l.created_at,
              (SELECT max(c.created_at) FROM contact_logs c WHERE c.lead_id = l.id),
              (SELECT max(a.done_at) FROM activities a WHERE a.lead_id = l.id AND a.done_at IS NOT NULL),
              (SELECT max(e.occurred_at) FROM lead_stage_events e
                WHERE e.lead_id = l.id AND e.origin = 'manual' AND e.undone_at IS NULL)
            ) AS last_touch
          ) t
          WHERE l.install_timeline = 'm0_3' AND ${LIVE_LEAD}
            AND t.last_touch > $1 AND t.last_touch <= $2
            AND NOT EXISTS (
              SELECT 1 FROM activities p WHERE p.lead_id = l.id AND p.done_at IS NULL AND p.due_at > $3
            )
          ORDER BY t.last_touch, l.id`,
        [after, until, now],
      );
      return rows.map((r): IdleHotLeadRow => ({
        leadId: r.lead_id,
        userId: r.assigned_user_id,
        leadName: r.full_name,
        company: r.company,
        country: r.country,
        lastTouchAt: date(r.last_touch),
      }));
    },

    async untouchedLeads(after, until) {
      // Hiç dokunulmamış: temas kaydı, iş (açık ya da tamamlanmış) ve elle aşama değişikliği yok. Açık işi olan lead'in
      // işi kendi bildirimini üretir (K3); temas geçmişi bilinmeyen eski liste kaydı sayılmaz.
      const rows = await q.query<LeadCols & { created_at: Date | string }>(
        `SELECT l.id AS lead_id, l.assigned_user_id, l.full_name, l.company, l.country, l.created_at
           FROM leads l
          WHERE (l.install_timeline IS NULL OR l.install_timeline <> 'm0_3') AND ${LIVE_LEAD}
            AND NOT l.contact_history_unknown
            AND l.created_at > $1 AND l.created_at <= $2
            AND NOT EXISTS (SELECT 1 FROM contact_logs c WHERE c.lead_id = l.id)
            AND NOT EXISTS (SELECT 1 FROM activities a WHERE a.lead_id = l.id)
            AND NOT EXISTS (
              SELECT 1 FROM lead_stage_events e WHERE e.lead_id = l.id AND e.origin = 'manual' AND e.undone_at IS NULL
            )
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
      const run = async (sql: string) => (n += (await q.query<{ id: string }>(sql, [now])).length);
      // İş bildirimleri: iş yapıldı, ertelendi (vadesi ileri alındı), silindi; lead kapandı / silindi / devredildi.
      // Anahtar `tür:işId:vade` (notificationSweeps.ts).
      await run(
        `UPDATE user_notifications n SET read_at = $1
          WHERE n.read_at IS NULL AND n.created_at <= $1
            AND n.type IN ('activity_due','activity_overdue','activity_overdue_manager')
            AND NOT EXISTS (
              SELECT 1 FROM activities a JOIN leads l ON l.id = a.lead_id
               WHERE a.id::text = split_part(n.dedupe_key, ':', 2) AND a.done_at IS NULL AND a.due_at <= $1
                 AND ${LIVE_LEAD}
                 AND (n.type NOT IN ${OWNER_TYPES} OR l.assigned_user_id = n.user_id)
            )
          RETURNING n.id`,
      );
      // Bekleyen lead bildirimleri: lead'e dokunuldu, ileri tarihli iş planlandı, kapandı / silindi / devredildi.
      await run(
        `UPDATE user_notifications n SET read_at = $1
          WHERE n.read_at IS NULL AND n.created_at <= $1
            AND n.type IN ('hot_untouched','hot_untouched_manager','lead_untouched','lead_untouched_manager')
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
