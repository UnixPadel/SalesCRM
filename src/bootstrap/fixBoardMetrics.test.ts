import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgliteDb, migrate, MIGRATIONS_DIR, readMigrations, type Db } from "../modules/shared/db";
import { FixedClock, silentLogger, unwrap, uuidGenerator } from "../modules/shared/kernel";
import { createSalesPipeline, type SalesPipeline } from "../modules/sales-pipeline/application";
import { PgUnitOfWork } from "../modules/sales-pipeline/infrastructure";
import { restoreCheckpoint } from "./checkpoints";
import {
  applyBoardMetrics,
  BOARD_MOVES,
  NO_ANSWER_NEGATIVES,
  planBoardMetrics,
  type BoardMove,
} from "./fixBoardMetrics";

const CREATED = new Date("2025-11-11T09:00:00Z");
const TOUCH = new Date("2026-11-20T09:00:00Z");
const AUDIT = new Date("2026-12-03T12:00:00Z");
const NOW = new Date("2026-12-03T15:00:00Z");
const clock = new FixedClock(CREATED);
let db: Db;
let sp: SalesPipeline;

async function lead(key: string) {
  clock.set(CREATED);
  return unwrap(
    await sp.createLead.execute({
      source: "web_form",
      platformLeadId: key,
      fullName: "Sentetik",
      email: `${key}@x.test`,
      country: "TR",
      isTest: false,
      actor: null,
    }),
  ).lead.id;
}
const touch = (leadId: string, outcome: string, at = TOUCH) =>
  db.query(
    `INSERT INTO activities (id, lead_id, type, subject, due_at, done_at, outcome, created_at, updated_at)
     VALUES ($1, $2, 'whatsapp', 'WhatsApp', $3, $3, $4, $3, $3)`,
    [uuidGenerator.next(), leadId, at, outcome],
  );
const stage = async (id: string) =>
  (await db.query<{ s: string }>("SELECT current_stage AS s FROM leads WHERE id = $1", [id]))[0]!.s;
const acts = (id: string) =>
  db.query<{ outcome: string; at: Date; est: boolean }>(
    "SELECT outcome, done_at AS at, date_estimated AS est FROM activities WHERE lead_id = $1 ORDER BY done_at",
    [id],
  );
const count = async (table: string) =>
  Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`))[0]!.n);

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

describe("fixBoardMetrics", () => {
  it("liste: her lead bir kez; 56 taşıma, 16 kayıt düzeltmesi; kayıp nedeni ve notu dolu", () => {
    expect(new Set(BOARD_MOVES.map((m) => m.id)).size).toBe(BOARD_MOVES.length);
    expect(BOARD_MOVES).toHaveLength(56);
    expect(Object.values(NO_ANSWER_NEGATIVES).reduce((a, b) => a + b, 0)).toBe(16);
    for (const m of BOARD_MOVES) {
      expect(m.id).toMatch(/^[0-9a-f]{8}$/);
      expect(Boolean(m.lost?.reason && m.lost.note)).toBe(m.to === "LOST");
    }
  });

  it("taşır, notu kayda çevirir, Olumsuz'u düzeltir; sinyal ve bildirim yok; hareket gören atlanır; geri alınır", async () => {
    const noAnswer = await lead("a");
    await touch(noAnswer, "negative");
    const noted = await lead("b");
    const offered = await lead("c");
    const lost = await lead("d");
    const moved = await lead("e");
    const fresh = await lead("f");
    await touch(fresh, "reply_received", new Date("2026-12-03T14:00:00Z"));
    const p = (id: string) => id.slice(0, 8);
    const moves: BoardMove[] = [
      { id: p(noAnswer), from: "NEW", to: "CONTACTED" },
      {
        id: p(noted),
        from: "NEW",
        to: "CONTACTED",
        contacts: [{ type: "email", outcome: "awaiting_reply", day: "2025-11-18", note: "n" }],
      },
      {
        id: p(offered),
        from: "NEW",
        to: "PROPOSAL",
        contacts: [{ type: "other", outcome: "proposal_sent", note: "n" }],
      },
      { id: p(lost), from: "NEW", to: "LOST", lost: { reason: "no_budget", note: "bütçe" }, today: true },
      { id: p(moved), from: "CONTACTED", to: "QUALIFIED" },
      { id: p(fresh), from: "NEW", to: "CONTACTED" },
      { id: "00000000", from: "NEW", to: "CONTACTED" },
    ];
    const outcomes = { [p(noAnswer)]: 1, [p(noted)]: 2 };
    const signals = await count("outbound_conversion_events");
    const bells = await count("user_notifications");

    const plan = await planBoardMetrics(db, { now: NOW, moves, outcomes, auditedAt: AUDIT });
    expect(plan.moves.map((m) => m.leadId)).toEqual([noAnswer, noted, offered, lost]);
    expect(plan.skipped.map((s) => `${s.kind}:${s.reason}`)).toEqual([
      "move:stage",
      "move:touched",
      "move:not_found",
      "outcome:count",
    ]);
    expect(await stage(noAnswer)).toBe("NEW"); // deneme yazmaz

    const r = await applyBoardMetrics(db, plan, { now: NOW });
    expect(r).toMatchObject({ moved: 4, contacts: 2, outcomes: 1, failed: [] });
    expect([await stage(noAnswer), await stage(noted), await stage(offered), await stage(lost)]).toEqual([
      "CONTACTED",
      "CONTACTED",
      "PROPOSAL",
      "LOST",
    ]);
    expect([await stage(moved), await stage(fresh)]).toEqual(["NEW", "NEW"]);
    expect((await acts(noAnswer)).map((a) => a.outcome)).toEqual(["awaiting_reply"]);
    const n = (await acts(noted))[0]!;
    expect([n.outcome, new Date(n.at).toISOString().slice(0, 10), n.est]).toEqual([
      "awaiting_reply",
      "2025-11-18",
      false,
    ]);
    const o = (await acts(offered))[0]!;
    expect([o.outcome, new Date(o.at), o.est]).toEqual(["proposal_sent", CREATED, true]);
    const at = async (id: string, s: string) =>
      new Date(
        (
          await db.query<{ at: Date }>(
            "SELECT occurred_at AS at FROM lead_stage_events WHERE lead_id = $1 AND stage_code = $2 AND undone_at IS NULL",
            [id, s],
          )
        )[0]!.at,
      );
    expect(await at(noAnswer, "CONTACTED")).toEqual(TOUCH);
    expect((await at(noted, "CONTACTED")).toISOString().slice(0, 10)).toBe("2025-11-18");
    expect(await at(lost, "LOST")).toEqual(NOW);
    expect(await count("outbound_conversion_events")).toBe(signals);
    expect(await count("user_notifications")).toBe(bells);

    const again = await planBoardMetrics(db, { now: NOW, moves, outcomes, auditedAt: AUDIT });
    expect(again.moves).toEqual([]);

    await restoreCheckpoint(db, r.checkpointId, "admin", NOW);
    expect([await stage(noAnswer), await stage(noted), await stage(offered), await stage(lost)]).toEqual([
      "NEW",
      "NEW",
      "NEW",
      "NEW",
    ]);
    expect((await acts(noAnswer)).map((a) => a.outcome)).toEqual(["negative"]);
    expect(await acts(noted)).toEqual([]);
  });
});
