import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgliteDb, migrate, MIGRATIONS_DIR, readMigrations, type Db } from "../modules/shared/db";
import { FixedClock, silentLogger, unwrap, uuidGenerator } from "../modules/shared/kernel";
import { createSalesPipeline, type SalesPipeline } from "../modules/sales-pipeline/application";
import { PgUnitOfWork } from "../modules/sales-pipeline/infrastructure";
import { restoreCheckpoint } from "./checkpoints";
import { applyStageFixes, findStageFixes } from "./fixBoardStages";

const CREATED = new Date("2026-10-01T09:00:00Z");
const TOUCH = new Date("2026-10-05T09:00:00Z");
const NOW = new Date("2026-12-02T09:00:00Z");
let db: Db;
let sp: SalesPipeline;

async function lead(email: string, over: { outcome?: string; status?: string; at?: Date; test?: boolean } = {}) {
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
  await db.query(
    `INSERT INTO activities (id, lead_id, type, subject, due_at, done_at, outcome, created_at, updated_at)
     VALUES ($1, $2, 'whatsapp', 'WhatsApp', $3, $3, $4, $3, $3)`,
    [uuidGenerator.next(), l.id, over.at ?? TOUCH, over.outcome ?? "awaiting_reply"],
  );
  if (over.status) await db.query("UPDATE leads SET customer_status = $2 WHERE id = $1", [l.id, over.status]);
  return l.id;
}
const stageOf = async (id: string) =>
  (await db.query<{ s: string }>("SELECT current_stage AS s FROM leads WHERE id = $1", [id]))[0]!.s;
const outbox = async () =>
  Number((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM outbound_conversion_events"))[0]!.n);

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db, readMigrations(MIGRATIONS_DIR));
  sp = createSalesPipeline({
    uow: new PgUnitOfWork(db, uuidGenerator),
    clock: new FixedClock(CREATED),
    ids: uuidGenerator,
    platforms: { enabledProviders: () => ["meta"] },
    events: { publish: async () => {} },
    logger: silentLogger,
    undoWindowMs: 0,
  });
});
afterAll(() => db.close());

describe("fixBoardStages", () => {
  it("yalnız temaslı, durumsuz Yeni lead taşınır; sinyalsiz; tekrar çalışınca aday yok; geri alınır", async () => {
    const a = await lead("a@x.test");
    const early = await lead("b@x.test", { at: new Date("2026-09-01T09:00:00Z") });
    const others = [
      await lead("c@x.test", { status: "interested" }),
      await lead("d@x.test", { status: "not_interested" }),
      await lead("e@x.test", { outcome: "negative" }),
      await lead("f@x.test", { outcome: "proposal_sent" }),
      await lead("g@x.test", { test: true }),
    ];
    const signals = await outbox();

    const found = await findStageFixes(db);
    expect(found.map((x) => x.id).sort()).toEqual([a, early].sort());
    expect(await stageOf(a)).toBe("NEW"); // deneme yazmaz
    expect(found.find((x) => x.id === early)?.at).toEqual(CREATED);

    const r = await applyStageFixes(db, found, { now: NOW });
    expect(r).toMatchObject({ moved: 2, failed: [] });
    expect([await stageOf(a), await stageOf(early)]).toEqual(["CONTACTED", "CONTACTED"]);
    for (const id of others) expect(await stageOf(id)).toBe("NEW");
    expect(await outbox()).toBe(signals);
    const ev = await db.query<{ at: Date }>(
      "SELECT occurred_at AS at FROM lead_stage_events WHERE lead_id = $1 AND stage_code = 'CONTACTED'",
      [a],
    );
    expect(new Date(ev[0]!.at)).toEqual(TOUCH);
    // Reklam geriye doldurması da bu olayları göndermez.
    const back = await sp.queries.stageEventsSince(new Date(0), ["web_form"]);
    expect(back.some((e) => e.leadId === a && e.occurredAt.getTime() === TOUCH.getTime())).toBe(false);

    expect(await findStageFixes(db)).toEqual([]);
    await restoreCheckpoint(db, r.checkpointId, "admin", NOW);
    expect([await stageOf(a), await stageOf(early)]).toEqual(["NEW", "NEW"]);
  });
});
