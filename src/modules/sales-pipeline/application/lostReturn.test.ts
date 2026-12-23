/** Kaybedildi'den otomatik dönüş (2026-12-23): 1 yıl kuralı, istisnalar, geri al / geri çekme, eski işler, sinyal. */
import { beforeEach, describe, expect, it } from "vitest";
import { unwrap } from "../../shared/kernel";
import type { StageCode } from "../domain";
import { ActionLog, InMemoryActionLogStore } from "./actionLog";
import { testDeps, type TestHarness } from "./fakes";
import { createSalesPipeline, type SalesPipeline } from "./index";
import { InMemoryNotificationStore, LeadNotifier, StaticUserDirectory } from "./notifications";

const ADMIN = { userId: "admin", isAdmin: true };
const REP = { userId: "rep-1", isAdmin: false };
const LOST_AT = new Date("2026-03-01T10:00:00Z");
const DUE = new Date("2027-03-01T10:00:00Z");

let h: TestHarness;
let sp: SalesPipeline;
let store: InMemoryNotificationStore;
let log: InMemoryActionLogStore;
let n = 0;

beforeEach(() => {
  h = testDeps();
  h.clock.set(LOST_AT);
  store = new InMemoryNotificationStore();
  log = new InMemoryActionLogStore();
  const notifier = new LeadNotifier({
    uow: h.uow,
    notifications: store,
    email: null,
    users: new StaticUserDirectory([]),
    clock: h.clock,
    ids: h.ids,
    logger: h.logger,
    publicBaseUrl: "",
  });
  sp = createSalesPipeline({
    ...h,
    platforms: { enabledProviders: () => ["meta"] },
    events: notifier,
    poolAlerts: notifier,
    actions: new ActionLog({ store: log, uow: h.uow, clock: h.clock, ids: h.ids, logger: h.logger }),
    team: { activeSalesUserIds: async () => ["rep-1"], inactiveUserIds: async () => new Set(["rep-old"]) },
  });
  n = 0;
});

const create = async (over: Record<string, unknown> = {}) =>
  unwrap(
    await sp.createLead.execute({
      source: "manual",
      fullName: `Kayıp ${++n}`,
      email: `kayip${n}@example.com`,
      country: "DE",
      actor: ADMIN,
      assignedUserId: "rep-1",
      confirmAfterClosed: true,
      ...over,
    }),
  ).lead.id;
const move = async (leadId: string, target: StageCode, actor = ADMIN) =>
  unwrap(
    await sp.changeLeadStage.execute({
      leadId,
      target,
      actor,
      lostReasonCode: "no_response",
      lostNote: "Dönüş yok",
      value: target === "WON" ? { amount: 100, currency: "EUR" } : null,
    }),
  );
const lostLead = async (over: Record<string, unknown> = {}) => {
  const id = await create(over);
  await move(id, "LOST");
  return id;
};
const lead = (id: string) => h.uow.state.leads.find((l) => l.id === id)!;
const live = (id: string) => h.uow.state.events.filter((e) => e.leadId === id && !e.undoneAt).map((e) => e.stageCode);
const contact = (leadId: string, actor = REP) =>
  sp.logContact.execute({ leadId, actor, type: "call", outcome: "awaiting_reply" });

describe("süre", () => {
  it("tam 1 yılda döner, bir saniye önce dönmez; geçmiş silinmez", async () => {
    const id = await lostLead();
    h.clock.set(new Date(DUE.getTime() - 1000));
    expect(await sp.lostReturns.run()).toMatchObject({ returned: 0 });
    expect(lead(id).currentStage).toBe("LOST");

    h.clock.set(DUE);
    expect(await sp.lostReturns.preview()).toEqual({ due: 1, held: 0 });
    expect(await sp.lostReturns.run()).toEqual({ returned: 1, pooled: 0, held: 0, failed: 0 });
    expect(lead(id)).toMatchObject({ currentStage: "NEW", assignedUserId: "rep-1" });
    expect(live(id)).toEqual(["NEW", "LOST", "NEW"]);
    expect(await sp.lostReturns.run()).toMatchObject({ returned: 0 });
  });

  it("yeniden kaybedilirse süre baştan sayılır", async () => {
    const id = await lostLead();
    h.clock.set(DUE);
    await sp.lostReturns.run();
    h.clock.set(new Date("2027-04-01T10:00:00Z"));
    await move(id, "LOST");
    h.clock.set(new Date("2028-03-31T10:00:00Z"));
    expect(await sp.lostReturns.run()).toMatchObject({ returned: 0 });
    h.clock.set(new Date("2028-04-01T10:00:00Z"));
    expect(await sp.lostReturns.run()).toMatchObject({ returned: 1 });
  });
});

describe("kimler döner", () => {
  it("test, silinmiş ve kazanılmış lead dönmez", async () => {
    const test = await lostLead();
    lead(test).isTest = true;
    const deleted = await lostLead();
    unwrap(await sp.deleteLead.execute({ leadId: deleted, actor: ADMIN, reason: "Yanlış kayıt açılmış" }));
    const won = await create();
    await move(won, "WON");
    h.clock.set(DUE);
    expect(await sp.lostReturns.run()).toMatchObject({ returned: 0, held: 0 });
  });

  it("aynı müşterinin açık lead'i varsa bekler; iki kayıp lead'den yalnız son kaybedilen döner", async () => {
    const held = await lostLead({ email: "ayni@example.com" });
    h.clock.set(new Date("2027-02-01T10:00:00Z"));
    const second = await create({ email: "ayni@example.com" });
    h.clock.set(DUE);
    expect(await sp.lostReturns.run()).toMatchObject({ returned: 0, held: 1 });
    // Yeni lead de kaybedildi: müşteri yeni kaybedildi, eski lead yine bekler.
    await move(second, "LOST");
    expect(await sp.lostReturns.run()).toMatchObject({ returned: 0, held: 1 });
    h.clock.set(new Date("2028-03-01T10:00:00Z"));
    expect(await sp.lostReturns.preview()).toEqual({ due: 1, held: 1 });
    expect(await sp.lostReturns.run()).toMatchObject({ returned: 1, held: 1 });
    expect(lead(second).currentStage).toBe("NEW");
    expect(lead(held).currentStage).toBe("LOST");
  });

  it("sorumlusu aktif olmayan lead havuza düşer; bildirim yalnız sorumluya ve tek özettir", async () => {
    await lostLead();
    await lostLead();
    const orphan = await lostLead();
    lead(orphan).assignedUserId = "rep-old";
    store.rows = [];
    h.clock.set(DUE);
    expect(await sp.lostReturns.run()).toMatchObject({ returned: 3, pooled: 1 });
    expect(lead(orphan).assignedUserId).toBeNull();
    expect(store.rows.map((r) => [r.userId, r.type, JSON.parse(r.body)])).toEqual([
      ["rep-1", "leads_returned", { count: 2 }],
    ]);
  });
});

describe("dönen lead", () => {
  const returned = async () => {
    // Lead ve eski işi Kaybedildi'den bir gün önce açıldı.
    h.clock.set(new Date(LOST_AT.getTime() - 86_400_000));
    const id = await create();
    unwrap(await contact(id));
    unwrap(await sp.addActivity.execute({ leadId: id, type: "call", dueAt: DUE, subject: "eski iş", actor: REP }));
    lead(id).customerStatus = "not_interested";
    h.clock.set(LOST_AT);
    await move(id, "LOST");
    h.clock.set(DUE);
    unwrap(await sp.addActivity.execute({ leadId: id, type: "call", dueAt: DUE, subject: "yeni iş", actor: REP }));
    await sp.lostReturns.run();
    return id;
  };

  it("müşteri durumu boşalır ve eski değer günlüğe Sistem adına yazılır", async () => {
    const id = await returned();
    expect(lead(id).customerStatus).toBeNull();
    expect(log.rows.filter((r) => r.actorUserId === "system")).toMatchObject([
      { action: "stage.changed", details: { from: "LOST", to: "NEW", auto: true, previousStatus: "not_interested" } },
    ]);
  });

  it("kayıptan önceki açık iş Bugün'de ve özette sayılmaz, sonra planlanan sayılır", async () => {
    const id = await returned();
    const today = await sp.activities.today(REP);
    expect([...today.overdue, ...today.today].map((x) => x.activity.subject)).toEqual(["yeni iş"]);
    const [item] = await sp.queries.list({ actor: REP });
    expect(item).toMatchObject({ id, openActivities: 1 });
    expect(h.uow.state.activities.filter((a) => a.subject === "eski iş")).toHaveLength(1);
  });

  it("dönüşün kendisi geri alınamaz; sonraki temas Contacted yapar ve geri alınabilir", async () => {
    const id = await returned();
    const undo = await sp.undoStageChange.execute({ leadId: id, actor: ADMIN });
    expect(!undo.ok && undo.error.code).toBe("undo.nothing");

    h.clock.set(new Date(DUE.getTime() + 3_600_000));
    await move(id, "CONTACTED", REP);
    expect(unwrap(await sp.queries.get(id, REP)).undo.available).toBe(true);
    expect(unwrap(await sp.undoStageChange.execute({ leadId: id, actor: REP })).revertedTo).toBe("NEW");

    // Dönüşten sonra iletişim kurulduysa kural eskisi gibi: Yeni lead'e dönmez.
    unwrap(await contact(id));
    const back = await sp.changeLeadStage.execute({ leadId: id, target: "NEW", actor: ADMIN });
    expect(!back.ok && back.error.code).toBe("stage.contacted_not_new");
  });

  it("yönetici yalnız dönüşten sonraki aşamalara geri çeker", async () => {
    const id = await create();
    await move(id, "QUALIFIED");
    await move(id, "LOST");
    h.clock.set(DUE);
    await sp.lostReturns.run();
    expect(unwrap(await sp.queries.get(id, ADMIN)).rollbackTargets).toEqual([]);
    await move(id, "PROPOSAL");
    expect(unwrap(await sp.queries.get(id, ADMIN)).rollbackTargets).toEqual(["NEW", "CONTACTED", "QUALIFIED"]);
    unwrap(await sp.changeLeadStage.execute({ leadId: id, target: "NEW", actor: ADMIN }));
    expect(live(id)).toEqual(["NEW", "CONTACTED", "QUALIFIED", "LOST", "NEW"]);
  });

  it("dönüş ve sonrası reklam platformlarına bildirilmez; öncekiler geriye doldurmada kalır", async () => {
    const id = await lostLead();
    const before = h.uow.state.outbox.length;
    expect(before).toBeGreaterThan(0);
    const known = (await sp.queries.stageEventsSince(new Date(0), ["manual"])).length;
    h.clock.set(DUE);
    await sp.lostReturns.run();
    await move(id, "QUALIFIED");
    expect(h.uow.state.outbox).toHaveLength(before);
    expect(await sp.queries.stageEventsSince(new Date(0), ["manual"])).toHaveLength(known);
  });
});
