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
  it("hiç temas edilmeyen lead: sıcak ve yalnız açık işi olan sayılır; temaslı ve temas geçmişi bilinmeyen sayılmaz", async () => {
    const rows = await pgSweepSource(db).untouchedLeads(ago(100), ago(48));
    expect(rows.map((r) => r.leadId)).toEqual([U(1), U(2), U(4)]);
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

  describe("dönüş zinciri (2026-12-01)", () => {
    const done = (id: number, leadId: number, at: Date, outcome: string | null, replied = false) =>
      db.query(
        `INSERT INTO activities (id, lead_id, type, subject, due_at, done_at, outcome, customer_replied)
         VALUES ($1,$2,'call','Ara',$3,$3,$4,$5)`,
        [U(id), U(leadId), at, outcome, replied],
      );

    beforeAll(async () => {
      const at = ago(10);
      await lead({ id: 20, createdAt: at }); // hiç temas yok
      await lead({ id: 21, createdAt: at, timeline: "m0_3" }); // temas var, dönüş yok (sıcak da sayılır)
      await contact(2101, 21, ago(5));
      await done(2102, 21, ago(4), "awaiting_reply");
      await lead({ id: 22, createdAt: at }); // dönüş alındı
      await done(2201, 22, ago(3), "reply_received");
      await lead({ id: 23, createdAt: at }); // Takip edilecek + "Müşteri cevap verdi"
      await done(2301, 23, ago(3), "follow_up", true);
      await lead({ id: 24, createdAt: at }); // Olumsuz
      await done(2401, 24, ago(3), "negative");
      await lead({ id: 25, createdAt: at, historyUnknown: true });
      await lead({ id: 26, createdAt: at }); // yalnız planlı iş: temas değil, ama zincir işin tarihine kadar durur (K8)
      await activity(2601, 26, ago(-5));
    });

    it("dönüş vermemiş lead'ler ve son temas; dönüş sayılan sonuç ya da işaret, eski kayıt, açık işi olan çıkmaz", async () => {
      const rows = await pgSweepSource(db).noReplyLeads(ago(11), ago(9));
      expect(rows.map((r) => [r.leadId, r.lastContactAt])).toEqual([
        [U(20), null],
        [U(21), ago(4)],
      ]);
      expect(rows[0]).toMatchObject({ userId: "12", leadName: "Lead 20", createdAt: ago(10) });
    });

    it("K5: dönüş gelince, sorumlu değişince ya da satışçı sonradan temas edince hatırlatma okundu olur", async () => {
      const store = pgNotificationStore(db);
      const note = (id: number, userId: string, leadId: number) =>
        store.insert({
          id: U(id),
          userId,
          type: "lead_no_reply",
          leadId: U(leadId),
          title: "x",
          body: "{}",
          createdAt: ago(2),
          readAt: null,
          dedupeKey: `lead_no_reply:${U(leadId)}:4`,
        });
      await note(601, "12", 20);
      await note(602, "12", 22);
      await note(603, "13", 20);
      const source = pgSweepSource(db);
      expect(await source.resolveStale(T)).toBe(2);
      const unread = await db.query<{ id: string }>(
        "SELECT id FROM user_notifications WHERE read_at IS NULL AND type = 'lead_no_reply'",
      );
      expect(unread.map((r) => r.id)).toEqual([U(601)]);

      await contact(2001, 20, ago(1));
      expect(await source.resolveStale(T)).toBe(1);
    });

    it("Kaybedildi zinciri: yalnız Kaybedildi'deki sahipli lead, son geçiş tarihiyle; temas edilince ya da açılınca okundu", async () => {
      const toLost = async (id: number, when: Date, undone: Date | null = null) =>
        db.query(
          `INSERT INTO lead_stage_events (id, lead_id, change_id, stage_code, occurred_at, sequence, actor_user_id, origin, undone_at)
           VALUES ($1,$2,$1,'LOST',$3,$4,'12','manual',$5)`,
          [U(8000 + id * 10 + (undone ? 1 : 0)), U(id), when, undone ? 1 : 2, undone],
        );
      for (const id of [80, 81, 82]) {
        await lead({ id, createdAt: ago(300), owner: id === 81 ? null : "12" });
        await toLost(id, ago(80));
        if (id !== 82) await db.query("UPDATE leads SET current_stage = 'LOST' WHERE id = $1", [U(id)]);
      }
      await toLost(80, ago(200), ago(100)); // geri alınmış eski geçiş sayılmaz
      const source = pgSweepSource(db);
      const rows = await source.lostLeads(ago(250), ago(72));
      expect(rows.map((r) => [r.leadId, r.userId, r.lostAt, r.lastContactAt])).toEqual([[U(80), "12", ago(80), null]]);

      const store = pgNotificationStore(db);
      const base = { type: "lead_lost_followup" as const, title: "x", body: "{}", createdAt: ago(2), readAt: null };
      await store.insert({ ...base, id: U(801), userId: "12", leadId: U(80), dedupeKey: "lost:80" });
      await store.insert({ ...base, id: U(802), userId: "12", leadId: U(82), dedupeKey: "lost:82" });
      await source.resolveStale(T);
      const unread = async () =>
        (
          await db.query<{ id: string }>(
            "SELECT id FROM user_notifications WHERE read_at IS NULL AND type = 'lead_lost_followup'",
          )
        ).map((r) => r.id);
      expect(await unread()).toEqual([U(801)]);
      await contact(8001, 80, ago(1));
      await source.resolveStale(T);
      expect(await unread()).toEqual([]);
    });

    it("K8: Kaybedildi'den sonra planlanan iş zinciri durdurur ve bildirilir; kaybedilmeden önceki açık iş saymaz", async () => {
      const task = (id: number, leadId: number, dueAt: Date, createdAt: Date) =>
        db.query(
          "INSERT INTO activities (id, lead_id, type, subject, due_at, created_at) VALUES ($1,$2,'call','Takip',$3,$4)",
          [U(id), U(leadId), dueAt, createdAt],
        );
      for (const id of [90, 91]) {
        await lead({ id, createdAt: ago(300) });
        await db.query(
          `INSERT INTO lead_stage_events (id, lead_id, change_id, stage_code, occurred_at, sequence, actor_user_id, origin)
           VALUES ($1,$2,$1,'LOST',$3,1,'12','manual')`,
          [U(9000 + id), U(id), ago(80)],
        );
        await db.query("UPDATE leads SET current_stage = 'LOST' WHERE id = $1", [U(id)]);
      }
      await task(9001, 90, ago(1), ago(90)); // kaybedilmeden önce planlanmış, açık kalmış
      await task(9101, 91, ago(1), ago(10)); // Kaybedildi'den sonra: satışçının seçtiği yeni tarih
      const source = pgSweepSource(db);
      const lost = await source.lostLeads(ago(250), ago(72));
      expect(lost.map((r) => r.leadId)).toContain(U(90));
      expect(lost.map((r) => r.leadId)).not.toContain(U(91));
      const due = await source.dueActivities(ago(24), T);
      expect(due.map((d) => d.activityId)).toContain(U(9101));
      expect(due.map((d) => d.activityId)).not.toContain(U(9001));

      const store = pgNotificationStore(db);
      const base = { type: "lead_lost_followup" as const, title: "x", body: "{}", createdAt: ago(2), readAt: null };
      await store.insert({ ...base, id: U(901), userId: "12", leadId: U(91), dedupeKey: "lost:91" });
      await store.insert({ ...base, id: U(902), userId: "12", leadId: U(90), dedupeKey: "lost:90" });
      await source.resolveStale(T);
      const unread = await db.query<{ id: string }>(
        "SELECT id FROM user_notifications WHERE read_at IS NULL AND id = ANY($1::uuid[]) ORDER BY id",
        [[U(901), U(902)]],
      );
      expect(unread.map((r) => r.id)).toEqual([U(902)]);
    });

    it("yeni adım kişinin aynı lead için önceki zincir satırlarını siler; başkasınınkine dokunmaz", async () => {
      const store = pgNotificationStore(db);
      const base = { type: "lead_no_reply" as const, title: "x", body: "{}", createdAt: T, readAt: null };
      await store.insert({ ...base, id: U(701), userId: "12", leadId: U(26), dedupeKey: "k:2" });
      await store.insert({ ...base, id: U(702), userId: "12", leadId: U(26), dedupeKey: "k:4" });
      await store.insert({ ...base, id: U(703), userId: "13", leadId: U(26), dedupeKey: "k:2" });
      await store.insert({ ...base, type: "activity_due", id: U(704), userId: "12", leadId: U(26), dedupeKey: "a" });
      expect(await store.deleteOthers("12", U(26), "lead_no_reply", U(702))).toBe(1);
      const left = await db.query<{ id: string }>("SELECT id FROM user_notifications WHERE lead_id = $1 ORDER BY id", [
        U(26),
      ]);
      expect(left.map((r) => r.id)).toEqual([U(702), U(703), U(704)]);
    });
  });
});
