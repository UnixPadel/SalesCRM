/** Satışçı tatilleri (migration 0034 `user_vacations`). */
import type { Queryable } from "../../shared/db";
import type { Vacation, VacationRepository } from "../domain";

interface Row extends Record<string, unknown> {
  user_id: string;
  ends_on: string | Date | null;
  started_at: Date | string;
  set_by: string;
  updated_at: Date | string;
}

const COLS = "user_id, ends_on::text AS ends_on, started_at, set_by, updated_at";
const date = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));
const day = (v: string | Date | null): string | null =>
  v === null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : v.slice(0, 10);

const fromRow = (r: Row): Vacation => ({
  userId: r.user_id,
  endsOn: day(r.ends_on),
  startedAt: date(r.started_at),
  setBy: r.set_by,
  updatedAt: date(r.updated_at),
});

export function pgVacationRepository(q: Queryable): VacationRepository {
  return {
    async get(userId) {
      const rows = await q.query<Row>(`SELECT ${COLS} FROM user_vacations WHERE user_id = $1`, [userId]);
      return rows[0] ? fromRow(rows[0]) : undefined;
    },
    async list() {
      const rows = await q.query<Row>(`SELECT ${COLS} FROM user_vacations ORDER BY ends_on NULLS LAST, user_id`);
      return rows.map(fromRow);
    },
    async activeUserIds(today) {
      const rows = await q.query<{ user_id: string }>(
        "SELECT user_id FROM user_vacations WHERE ends_on IS NULL OR ends_on >= $1::date",
        [today],
      );
      return new Set(rows.map((r) => r.user_id));
    },
    async upsert(v) {
      await q.query(
        `INSERT INTO user_vacations (user_id, ends_on, started_at, set_by, updated_at) VALUES ($1,$2::date,$3,$4,$5)
         ON CONFLICT (user_id) DO UPDATE
           SET ends_on = EXCLUDED.ends_on, started_at = EXCLUDED.started_at, set_by = EXCLUDED.set_by,
               updated_at = EXCLUDED.updated_at`,
        [v.userId, v.endsOn, v.startedAt, v.setBy, v.updatedAt],
      );
    },
    async remove(userId) {
      const rows = await q.query<{ user_id: string }>(
        "DELETE FROM user_vacations WHERE user_id = $1 RETURNING user_id",
        [userId],
      );
      return rows.length > 0;
    },
    async removeExpired(today) {
      const rows = await q.query<Row>(`DELETE FROM user_vacations WHERE ends_on < $1::date RETURNING ${COLS}`, [today]);
      return rows.map(fromRow);
    },
  };
}
