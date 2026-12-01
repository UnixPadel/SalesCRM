/**
 * A4 + A5 Postgres yolu (PGlite, migration 0028): Kaybedildi açıklaması yazılıp okunur; `activities.recorded_at`
 * yalnız trigger'la ve gerçek saatle yazılır (seçilen temas saati ya da gönderilen değer onu değiştiremez);
 * `firstRecordedContacts` aktarılan temasları atlar. Sentetik veri.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPgliteDb, migrate, MIGRATIONS_DIR, readMigrations, type Db } from "../../shared/db";
import { FixedClock, silentLogger, unwrap, uuidGenerator } from "../../shared/kernel";
import { createSalesPipeline, type SalesPipeline } from "../application";
import { PgUnitOfWork } from "./unitOfWork";

const ADMIN = { userId: "admin", isAdmin: true };
const REP = { userId: "rep-1", isAdmin: false };

let db: Db;
let uow: PgUnitOfWork;
let sp: SalesPipeline;
let n = 0;

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db, readMigrations(MIGRATIONS_DIR));
  uow = new PgUnitOfWork(db, uuidGenerator);
});
afterAll(() => db.close());
beforeEach(async () => {
  await db.exec(
    "TRUNCATE outbound_conversion_events, lead_stage_events, lead_consents, lead_attribution, contact_logs, activities, leads, persons CASCADE",
  );
  sp = createSalesPipeline({
    uow,
    // Uygulama saati geçmişte: recorded_at'in uygulamadan değil veritabanının gerçek saatinden geldiği görülsün.
    clock: new FixedClock("2026-11-10T10:00:00Z"),
    ids: uuidGenerator,
    platforms: { enabledProviders: () => [] },
    events: { publish: async () => {} },
    logger: silentLogger,
    undoWindowMs: 10 * 60_000,
  });
});

const lead = async () =>
  unwrap(
    await sp.createLead.execute({
      source: "manual",
      fullName: `PG Lead ${++n}`,
      email: `pg-lr${n}@example.test`,
      country: "TR",
      actor: ADMIN,
      assignedUserId: "rep-1",
    }),
  ).lead;

const recordedOf = async (leadId: string) =>
  (
    await db.query<{ id: string; done_at: Date | null; recorded_at: Date | null }>(
      "SELECT id, done_at, recorded_at FROM activities WHERE lead_id = $1",
      [leadId],
    )
  )[0]!;

describe("Kaybedildi açıklaması (Postgres)", () => {
  it("lost_note yazılır ve olayla geri okunur", async () => {
    const l = await lead();
    unwrap(
      await sp.changeLeadStage.execute({
        leadId: l.id,
        target: "LOST",
        actor: REP,
        lostReasonCode: "competitor",
        lostNote: "Rakip %10 ucuz",
        requireLostNote: true,
      }),
    );
    const events = await uow.run((r) => r.stageEvents.listByLead(l.id));
    expect(events.at(-1)).toMatchObject({
      stageCode: "LOST",
      lostReasonCode: "competitor",
      lostNote: "Rakip %10 ucuz",
    });
  });
});

describe("recorded_at trigger'ı (Postgres)", () => {
  it("geçmiş temas saati seçilse de recorded_at girişin gerçek saati; sonradan done_at düzenlemesi onu değiştirmez", async () => {
    const l = await lead();
    const started = Date.now();
    unwrap(
      await sp.logContact.execute({
        leadId: l.id,
        actor: REP,
        type: "call",
        outcome: "reply_received",
        occurredAt: new Date("2026-11-09T08:00:00Z"),
      }),
    );
    const row = await recordedOf(l.id);
    expect(row.done_at?.toISOString()).toBe("2026-11-09T08:00:00.000Z");
    expect(row.recorded_at!.getTime()).toBeGreaterThanOrEqual(started - 1000);
    const first = row.recorded_at!.getTime();

    await db.query("UPDATE activities SET done_at = $2, recorded_at = $3 WHERE id = $1", [
      row.id,
      new Date("2026-11-01T08:00:00Z"),
      new Date("2020-01-01T00:00:00Z"),
    ]);
    expect((await recordedOf(l.id)).recorded_at!.getTime()).toBe(first);

    await db.query("UPDATE activities SET done_at = NULL, outcome = NULL WHERE id = $1", [row.id]);
    expect((await recordedOf(l.id)).recorded_at).toBeNull();
  });

  it("eklemede gönderilen recorded_at yok sayılır; açık (yapılmamış) aktivitede NULL kalır", async () => {
    const l = await lead();
    unwrap(
      await sp.addActivity.execute({
        leadId: l.id,
        type: "call",
        subject: "Ara",
        dueAt: new Date("2026-11-11T07:00:00Z"),
        actor: REP,
      }),
    );
    expect((await recordedOf(l.id)).recorded_at).toBeNull();
    const id = (await recordedOf(l.id)).id;
    await db.query("UPDATE activities SET recorded_at = $2 WHERE id = $1", [id, new Date("2020-01-01T00:00:00Z")]);
    expect((await recordedOf(l.id)).recorded_at).toBeNull();
  });

  it("firstRecordedContacts en erken girişi verir, aktarılan temasları atlar", async () => {
    const a = await lead();
    const b = await lead();
    unwrap(await sp.logContact.execute({ leadId: a.id, actor: REP, type: "call", outcome: "reply_received" }));
    unwrap(await sp.logContact.execute({ leadId: b.id, actor: REP, type: "email", outcome: "awaiting_reply" }));
    await db.query("UPDATE activities SET legacy_id = 'excel:temas:1' WHERE lead_id = $1", [b.id]);
    const rows = await uow.run((r) => r.activities.firstRecordedContacts([a.id, b.id]));
    expect(rows.map((x) => x.leadId)).toEqual([a.id]);
    expect(rows[0]!.recordedAt.getTime()).toBe((await recordedOf(a.id)).recorded_at!.getTime());
  });
});
