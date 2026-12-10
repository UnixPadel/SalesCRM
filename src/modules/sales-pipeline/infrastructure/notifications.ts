import type { Queryable } from "../../shared/db";
import type { Notification, NotificationStore, NotificationType } from "../application";

interface Row extends Record<string, unknown> {
  id: string;
  user_id: string;
  type: string;
  lead_id: string | null;
  title: string;
  body: string;
  created_at: Date | string;
  read_at: Date | string | null;
}

const date = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));
const fromRow = (r: Row): Notification => ({
  id: r.id,
  userId: r.user_id,
  type: r.type as NotificationType,
  leadId: r.lead_id,
  title: r.title,
  body: r.body,
  createdAt: date(r.created_at),
  readAt: r.read_at === null ? null : date(r.read_at),
});

const COLS = "id, user_id, type, lead_id, title, body, created_at, read_at";

export function pgNotificationStore(q: Queryable): NotificationStore {
  return {
    async insert(n) {
      // Aynı (kişi, dedupe_key) ikinci kez yazılmaz (migration 0023, kısmi tekil indeks).
      const r = await q.query<{ id: string }>(
        `INSERT INTO user_notifications (${COLS}, dedupe_key) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING RETURNING id`,
        [n.id, n.userId, n.type, n.leadId, n.title, n.body, n.createdAt, n.readAt, n.dedupeKey ?? null],
      );
      return r.length > 0;
    },
    async listForUser(userId, limit) {
      return (
        await q.query<Row>(
          `SELECT ${COLS} FROM user_notifications WHERE user_id = $1 ORDER BY created_at DESC, id LIMIT $2`,
          [userId, limit],
        )
      ).map(fromRow);
    },
    async unreadCount(userId) {
      const r = await q.query<{ n: number | string }>(
        "SELECT count(*)::int AS n FROM user_notifications WHERE user_id = $1 AND read_at IS NULL",
        [userId],
      );
      return Number(r[0]?.n ?? 0);
    },
    async markRead(id, userId, now) {
      const r = await q.query<{ id: string }>(
        "UPDATE user_notifications SET read_at = coalesce(read_at, $3) WHERE id = $1 AND user_id = $2 RETURNING id",
        [id, userId, now],
      );
      return r.length > 0;
    },
    async hasRecent(userId, leadId, types, since) {
      const r = await q.query<{ one: number }>(
        `SELECT 1 AS one FROM user_notifications
          WHERE user_id = $1 AND lead_id = $2 AND type = ANY($3::text[]) AND created_at > $4 LIMIT 1`,
        [userId, leadId, [...types], since],
      );
      return r.length > 0;
    },
    async deleteOthers(userId, leadId, type, keepId) {
      const r = await q.query<{ id: string }>(
        "DELETE FROM user_notifications WHERE user_id = $1 AND lead_id = $2 AND type = $3 AND id <> $4 RETURNING id",
        [userId, leadId, type, keepId],
      );
      return r.length;
    },
    async deleteForLead(leadId, type, exceptUserId) {
      const r = await q.query<{ id: string }>(
        "DELETE FROM user_notifications WHERE lead_id = $1 AND type = $2 AND user_id <> $3 RETURNING id",
        [leadId, type, exceptUserId],
      );
      return r.length;
    },
    async markAllRead(userId, now) {
      const r = await q.query<{ id: string }>(
        "UPDATE user_notifications SET read_at = $2 WHERE user_id = $1 AND read_at IS NULL RETURNING id",
        [userId, now],
      );
      return r.length;
    },
  };
}
