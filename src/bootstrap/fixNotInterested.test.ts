import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgliteDb, migrate, MIGRATIONS_DIR, readMigrations, type Db } from "../modules/shared/db";
import { FixedClock, silentLogger, unwrap, uuidGenerator } from "../modules/shared/kernel";
import { createSalesPipeline, type SalesPipeline } from "../modules/sales-pipeline/application";
import { PgUnitOfWork } from "../modules/sales-pipeline/infrastructure";
import { restoreCheckpoint } from "./checkpoints";
import { applyNotInterestedFixes, findNotInterestedFixes, NOT_INTERESTED_NOTE } from "./fixNotInterested";

const ADMIN = { userId: "admin", isAdmin: true };
const CREATED = new Date("2026-10-01T09:00:00Z");
const MOVED = new Date("2026-10-08T09:00:00Z");
const TOUCH = new Date("2026-10-15T09:00:00Z");
const NOW = new Date("2026-12-03T09:00:00Z");
const clock = new FixedClock(CREATED);
let db: Db;
let sp: SalesPipeline;

async function lead(email: string, over: { status?: string; stage?: string; touch?: Date; test?: boolean } = {}) {
  clock.set(CREATED);
  const l = unwrap(
    await sp.createLead.execute({
      source: "web_form",
      platformLeadId: email.replace("@", "-"),
      fullName: "Sentetik",
      email,
      country: "TR",
      isTest: over.test ?? false,
      actor: null,
    }),
  ).lead;
  if (over.stage) {
    clock.set(MOVED);
    unwrap(
      await sp.changeLeadStage.execute({
        leadId: l.id,
        target: over.stage as "CONTACTED",
        actor: ADMIN,
        ...(over.stage === "WON" ? { value: { amount: 1000, currency: "EUR" } } : {}),
      }),
    );
  }
  if (over.touch) {
    await db.query(
      `INSERT INTO activities (id, lead_id, type, subject, due_at, done_at, outcome, created_at, updated_at)
       VALUES ($1, $2, 'whatsapp', 'WhatsApp', $3, $3, 'reply_received', $3, $3)`,
      [uuidGenerator.next(), l.id, over.touch],
    );
  }
  const status = over.status === undefined ? "not_interested" : over.status;
  await db.query("UPDATE leads SET customer_status = $2 WHERE id = $1", [l.id, status || null]);
  return l.id;
}
const row = async (id: string) =>
  (
    await db.query<{ s: string; c: string | null }>(
      "SELECT current_stage AS s, customer_status AS c FROM leads WHERE id = $1",
      [id],
    )
  )[0]!;
const lostEvent = async (id: string) =>
  (
    await db.query<{ at: Date; reason: string; note: string }>(
      `SELECT occurred_at AS at, lost_reason_code AS reason, lost_note AS note FROM lead_stage_events
        WHERE lead_id = $1 AND stage_code = 'LOST' AND undone_at IS NULL`,
      [id],
    )
  )[0]!;
const outbox = async () =>
  Number((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM outbound_conversion_events"))[0]!.n);

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db, readMigrations(MIGRATIONS_DIR));
  sp = createSalesPipeline({
    uow: new PgUnitOfWork(db, uuidGenerator),
    clock,
    ids: uuidGenerator,
    platforms: { enabledProviders: () => ["meta"] },
    events: { publish: async () => {} },
    logger: silentLogger,
    undoWindowMs: 0,
  });
});
afterAll(() => db.close());

describe("fixNotInterested", () => {
  it("açık İlgisiz lead'ler Kaybedildi olur; tarih son iletişim; sinyalsiz; tekrar çalışınca 0; geri alınır", async () => {
    const touched = await lead("a@x.test", { stage: "CONTACTED", touch: TOUCH });
    const untouched = await lead("b@x.test");
    const movedAfter = await lead("c@x.test", { stage: "QUALIFIED", touch: new Date("2026-10-03T09:00:00Z") });
    const won = await lead("d@x.test", { stage: "WON", touch: TOUCH });
    const interested = await lead("e@x.test", { status: "interested" });
    const empty = await lead("f@x.test", { status: "" });
    const test = await lead("g@x.test", { test: true });
    const moved = [touched, untouched, movedAfter];
    const signals = await outbox();

    const found = await findNotInterestedFixes(db);
    expect(found.map((x) => x.id).sort()).toEqual([...moved].sort());
    expect((await row(touched)).s).toBe("CONTACTED"); // deneme yazmaz

    const r = await applyNotInterestedFixes(db, found, { now: NOW });
    expect(r).toMatchObject({ moved: 3, failed: [] });
    for (const id of moved) expect(await row(id)).toEqual({ s: "LOST", c: "not_interested" });
    expect((await row(won)).s).toBe("WON");
    for (const id of [interested, empty, test]) expect((await row(id)).s).toBe("NEW");
    expect(await outbox()).toBe(signals);

    const ev = await lostEvent(touched);
    expect(new Date(ev.at)).toEqual(TOUCH);
    expect([ev.reason, ev.note]).toEqual(["not_interested", NOT_INTERESTED_NOTE]);
    // İletişimi yoksa açılış günü; son aşama değişikliği iletişimden sonraysa o gün.
    expect(new Date((await lostEvent(untouched)).at)).toEqual(CREATED);
    expect(new Date((await lostEvent(movedAfter)).at)).toEqual(MOVED);

    expect(await findNotInterestedFixes(db)).toEqual([]);
    await restoreCheckpoint(db, r.checkpointId, "admin", NOW);
    expect([(await row(touched)).s, (await row(untouched)).s, (await row(movedAfter)).s]).toEqual([
      "CONTACTED",
      "NEW",
      "QUALIFIED",
    ]);
  });
});
