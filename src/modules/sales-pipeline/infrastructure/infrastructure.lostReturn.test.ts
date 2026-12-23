/** Kaybedildi'den otomatik dönüş, Postgres yolu (PGlite): aday sorgusu, koşullu yazım, bildirim taraması. */
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { createPgliteDb, migrate, MIGRATIONS_DIR, readMigrations, type Db } from "../../shared/db";
import { FixedClock, silentLogger, unwrap, uuidGenerator } from "../../shared/kernel";
import { createSalesPipeline, type SalesPipeline } from "../application";
import { pgSweepSource } from "./sweepSource";
import { PgUnitOfWork } from "./unitOfWork";

const ADMIN = { userId: "admin", isAdmin: true };
const LOST_AT = new Date("2026-03-01T10:00:00Z");
const DUE = new Date("2027-03-01T10:00:00Z");

let db: Db;
let uow: PgUnitOfWork;
let clock: FixedClock;
let sp: SalesPipeline;
let n = 0;

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db, readMigrations(MIGRATIONS_DIR));
  uow = new PgUnitOfWork(db, uuidGenerator);
});
afterAll(() => db.close());
beforeEach(() => {
  clock = new FixedClock(LOST_AT.toISOString());
  sp = createSalesPipeline({
    uow,
    clock,
    ids: uuidGenerator,
    platforms: { enabledProviders: () => [] },
    events: { publish: async () => {} },
    logger: silentLogger,
    undoWindowMs: 10 * 60_000,
  });
});

const lost = async () => {
  const { lead } = unwrap(
    await sp.createLead.execute({
      source: "manual",
      fullName: `Kayıp ${++n}`,
      email: `kayip${n}@example.test`,
      country: "TR",
      actor: ADMIN,
      assignedUserId: "rep-1",
    }),
  );
  unwrap(
    await sp.addActivity.execute({
      leadId: lead.id,
      type: "call",
      dueAt: new Date(DUE.getTime() + 60_000),
      actor: ADMIN,
    }),
  );
  clock.set(new Date(clock.now().getTime() + 1000));
  unwrap(
    await sp.changeLeadStage.execute({
      leadId: lead.id,
      target: "LOST",
      actor: ADMIN,
      lostReasonCode: "not_interested",
    }),
  );
  return lead.id;
};
const row = async (id: string) =>
  (
    await db.query<{ s: string; c: string | null }>(
      "SELECT current_stage AS s, customer_status AS c FROM leads WHERE id = $1",
      [id],
    )
  )[0];

it("süresi dolan döner, dolmayan kalır; eski işi bildirilmez; ikinci koşu bir şey yapmaz", async () => {
  const old = await lost();
  await db.query("UPDATE leads SET customer_status = 'not_interested' WHERE id = $1", [old]);
  clock.set(new Date("2026-06-01T10:00:00Z"));
  const recent = await lost();

  clock.set(new Date(DUE.getTime() + 1000));
  expect(await sp.lostReturns.run()).toEqual({ returned: 1, pooled: 0, held: 0, failed: 0 });
  expect(await row(old)).toEqual({ s: "NEW", c: null });
  expect(await row(recent)).toMatchObject({ s: "LOST" });
  expect(await sp.lostReturns.run()).toMatchObject({ returned: 0 });

  const after = new Date(DUE.getTime() + 3_600_000);
  expect(await pgSweepSource(db).dueActivities(DUE, after)).toEqual([]);
  unwrap(
    await sp.addActivity.execute({ leadId: old, type: "call", dueAt: new Date(DUE.getTime() + 120_000), actor: ADMIN }),
  );
  expect((await pgSweepSource(db).dueActivities(DUE, after)).map((r) => r.leadId)).toEqual([old]);
});

it("koşullu yazım: lead artık Kaybedildi'de değilse dokunmaz", async () => {
  const id = await lost();
  expect(await uow.run((r) => r.leads.returnFromLost(id, DUE))).toBe(true);
  expect(await uow.run((r) => r.leads.returnFromLost(id, DUE))).toBe(false);
});
