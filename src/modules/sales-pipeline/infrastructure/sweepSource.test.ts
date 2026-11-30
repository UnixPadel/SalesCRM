import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgliteDb, migrate, MIGRATIONS_DIR, readMigrations, type Db } from "../../shared/db";
import { pgNotificationStore } from "./notifications";
import { pgSweepSource } from "./sweepSource";

/** 2026-11-30: ilk temas (A2), havuz (A3) ve çözülmüş uyarıların kapanması (K5) sorguları. */
let db: Db;
const T = new Date("2026-11-30T12:00:00Z");
const ago = (h: number) => new Date(T.getTime() - h * 3_600_000);
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

interface LeadSeed {
  id: number;
  source?: string;
  platformId?: string | null;
  owner?: string | null;
  createdAt?: Date;
  timeline?: string | null;
  isTest?: boolean;
  historyUnknown?: boolean;
}

async function lead(s: LeadSeed) {
  await db.query("INSERT INTO persons (id) VALUES ($1)", [U(1000 + s.id)]);
  await db.query(
    `INSERT INTO leads (id, source, platform_lead_id, person_id, full_name, current_stage, assigned_user_id, created_at,
                        install_timeline, is_test, contact_history_unknown)
     VALUES ($1,$2,$3,$4,$5,'NEW',$6,$7,$8,$9,$10)`,
    [
      U(s.id),
      s.source ?? "meta_form",
      s.platformId ?? `p${s.id}`,
      U(1000 + s.id),
      `Lead ${s.id}`,
      s.owner === undefined ? "12" : s.owner,
      s.createdAt ?? ago(50),
      s.timeline ?? null,
      s.isTest ?? false,
      s.historyUnknown ?? false,
    ],
  );
}

const activity = (id: number, leadId: number, dueAt: Date, doneAt: Date | null = null) =>
  db.query("INSERT INTO activities (id, lead_id, type, subject, due_at, done_at) VALUES ($1,$2,'call','Ara',$3,$4)", [
    U(id),
    U(leadId),
    dueAt,
    doneAt,
  ]);

const contact = (id: number, leadId: number, at: Date) =>
  db.query("INSERT INTO contact_logs (id, lead_id, actor_user_id, created_at) VALUES ($1,$2,'12',$3)", [
    U(id),
    U(leadId),
    at,
  ]);

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db, readMigrations(MIGRATIONS_DIR));
  await lead({ id: 1 }); // hiç dokunulmamış
  await lead({ id: 2, timeline: "m0_3" }); // sıcak: kendi kuralı var
  await lead({ id: 3 }); // temas var
  await contact(301, 3, ago(40));
  await lead({ id: 4 }); // açık işi var
  await activity(401, 4, ago(49));
  await lead({ id: 5, historyUnknown: true });
  await lead({ id: 6, owner: null, createdAt: ago(1) }); // havuz, reklam formu
  await lead({ id: 7, owner: null, source: "import", platformId: "sheet:abc", createdAt: ago(1) }); // tablo eşitlemesi
  await lead({ id: 8, owner: null, source: "import", platformId: "excel:1", createdAt: ago(1) }); // Excel
  await lead({ id: 9, owner: null, source: "manual", platformId: null, createdAt: ago(1) });
  await lead({ id: 10, owner: null, isTest: true, createdAt: ago(1) });
});
afterAll(() => db.close());

describe("pgSweepSource (PGlite)", () => {
  it("hiç temas edilmeyen lead: sıcak, temaslı, açık işli ve temas geçmişi bilinmeyen sayılmaz", async () => {
    const rows = await pgSweepSource(db).untouchedLeads(ago(100), ago(48));
    expect(rows.map((r) => r.leadId)).toEqual([U(1)]);
    expect(rows[0]).toMatchObject({ userId: "12", leadName: "Lead 1", createdAt: ago(50) });
  });

  it("havuz: yalnız canlı gelen (reklam formu, form tablosu), sahipsiz, test olmayan lead", async () => {
    const rows = await pgSweepSource(db).poolLeads(ago(24), T);
    expect(rows.map((r) => [r.leadId, r.source])).toEqual([
      [U(6), "meta_form"],
      [U(7), "import"],
    ]);
  });

  it("durumu çözülen okunmamış uyarılar okundu olur; süren uyarılar kalır", async () => {
    const store = pgNotificationStore(db);
    const note = (id: number, userId: string, type: string, leadId: number, dedupeKey: string) =>
      store.insert({
        id: U(id),
        userId,
        type: type as never,
        leadId: U(leadId),
        title: "x",
        body: "{}",
        createdAt: ago(2),
        readAt: null,
        dedupeKey,
      });
    await note(
      501,
      "admin",
      "activity_overdue_manager",
      4,
      `activity_overdue_manager:${U(401)}:${ago(49).toISOString()}`,
    );
    await note(502, "12", "lead_untouched", 1, `lead_untouched:${U(1)}`);
    await note(503, "13", "lead_untouched", 1, `lead_untouched:${U(1)}:eski-sahip`);
    await note(504, "admin", "pool_lead", 6, `pool_lead:${U(6)}`);
    const unread = async () =>
      (await db.query<{ id: string }>("SELECT id FROM user_notifications WHERE read_at IS NULL ORDER BY id")).map(
        (r) => r.id,
      );
    const source = pgSweepSource(db);
    expect(await store.hasRecent("admin", U(4), ["activity_overdue_manager", "hot_untouched_manager"], ago(3))).toBe(
      true,
    );
    expect(await store.hasRecent("admin", U(4), ["activity_overdue_manager"], ago(1))).toBe(false);
    expect(await store.hasRecent("admin", U(4), ["hot_untouched_manager"], ago(3))).toBe(false);

    // Lead 1'in sorumlusu artık 13 değil: eski sahibin uyarısı kapanır.
    expect(await source.resolveStale(T)).toBe(1);
    expect(await unread()).toEqual([U(501), U(502), U(504)]);

    await db.query("UPDATE activities SET done_at = $1 WHERE id = $2", [ago(1), U(401)]);
    await contact(302, 1, ago(1));
    await db.query("UPDATE leads SET assigned_user_id = '12' WHERE id = $1", [U(6)]);
    expect(await source.resolveStale(T)).toBe(3);
    expect(await unread()).toEqual([]);
  });
});
