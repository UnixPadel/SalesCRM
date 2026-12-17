/** Havuzu dağıt (2026-12-10): yetki, eşit bölüşüm, kapanmış / test lead'i, tek özet bildirim, yarış. */
import { beforeEach, describe, expect, it } from "vitest";
import { unwrap } from "../../shared/kernel";
import type { Repositories, UnitOfWork } from "../domain";
import { ActionLog, InMemoryActionLogStore } from "./actionLog";
import { testDeps, type TestHarness } from "./fakes";
import { createSalesPipeline, type SalesPipeline } from "./index";
import { InMemoryNotificationStore, LeadNotifier, StaticUserDirectory } from "./notifications";

const ADMIN = { userId: "admin", isAdmin: true };
const REP1 = { userId: "rep-1", isAdmin: false };

let h: TestHarness;
let sp: SalesPipeline;
let store: InMemoryNotificationStore;
let log: InMemoryActionLogStore;
let notifier: LeadNotifier;
let n = 0;

const deps = () => ({
  ...h,
  events: notifier,
  poolAlerts: notifier,
  actions: new ActionLog({ store: log, uow: h.uow, clock: h.clock, ids: h.ids, logger: h.logger }),
  team: { activeSalesUserIds: async () => ["rep-1", "rep-2", "rep-3"] },
  random: () => 0.42,
});

beforeEach(() => {
  h = testDeps();
  store = new InMemoryNotificationStore();
  log = new InMemoryActionLogStore();
  notifier = new LeadNotifier({
    uow: h.uow,
    notifications: store,
    email: null,
    users: new StaticUserDirectory([{ id: "admin", name: "Elshan", email: "admin@example.com" }]),
    clock: h.clock,
    ids: h.ids,
    logger: h.logger,
    publicBaseUrl: "",
    salesTeam: async () => ["rep-1", "rep-2", "rep-3"],
  });
  sp = createSalesPipeline(deps());
  n = 0;
});

const poolLead = async (over: Record<string, unknown> = {}) =>
  unwrap(
    await sp.createLead.execute({
      source: "manual",
      fullName: `Havuz ${++n}`,
      email: `havuz${n}@example.com`,
      country: "DE",
      actor: ADMIN,
      assignedUserId: null,
      ...over,
    }),
  ).lead;

const owners = () => {
  const m = new Map<string, number>();
  for (const l of h.uow.state.leads) {
    if (l.assignedUserId) m.set(l.assignedUserId, (m.get(l.assignedUserId) ?? 0) + 1);
  }
  return m;
};

describe("havuzu dağıt", () => {
  it("yalnız yönetici; kişi seçilmeli ve aktif satışçı olmalı", async () => {
    await poolLead();
    const rep = await sp.territories.distributePool({ actor: REP1, userIds: ["rep-1"], dryRun: false });
    expect(!rep.ok && rep.error.code).toBe("admin_only");
    const none = await sp.territories.distributePool({ actor: ADMIN, userIds: [], dryRun: true });
    expect(!none.ok && none.error.code).toBe("pool.users_required");
    const bad = await sp.territories.distributePool({ actor: ADMIN, userIds: ["rep-1", "viewer"], dryRun: true });
    expect(!bad.ok && bad.error).toMatchObject({ code: "pool.user_not_sales", details: { userId: "viewer" } });
    expect(owners().size).toBe(0);
  });

  it("önizleme yazmaz; uygulama açık havuz lead'lerini eşit böler, kapanmış ve test lead'ine dokunmaz", async () => {
    for (let i = 0; i < 7; i++) await poolLead();
    const won = await poolLead();
    h.uow.state.leads.find((l) => l.id === won.id)!.currentStage = "WON";
    const test = await poolLead({ isTest: true });
    h.uow.state.leads.find((l) => l.id === test.id)!.isTest = true;

    const preview = unwrap(
      await sp.territories.distributePool({ actor: ADMIN, userIds: ["rep-1", "rep-2"], dryRun: true }),
    );
    expect(preview).toMatchObject({ dryRun: true, total: 7, skipped: 0 });
    expect(owners().size).toBe(0);

    const done = unwrap(
      await sp.territories.distributePool({ actor: ADMIN, userIds: ["rep-1", "rep-2", "rep-3"], dryRun: false }),
    );
    expect(done).toMatchObject({ dryRun: false, total: 7, skipped: 0 });
    expect(done.byUser.map((u) => u.count)).toEqual([3, 2, 2]);
    expect([...owners().values()].sort()).toEqual([2, 2, 3]);
    expect(h.uow.state.leads.find((l) => l.id === won.id)?.assignedUserId).toBeNull();
    expect(h.uow.state.leads.find((l) => l.id === test.id)?.assignedUserId).toBeNull();

    // Lead başına "lead atandı" bildirimi yok; her kişiye tek özet.
    expect(store.rows.filter((r) => r.type === "lead_assigned")).toEqual([]);
    const summary = store.rows.filter((r) => r.type === "pool_distributed");
    expect(summary.map((r) => [r.userId, JSON.parse(r.body).count]).sort()).toEqual(
      done.byUser.map((u) => [u.userId, u.count]).sort(),
    );
    expect(JSON.parse(summary[0]!.body)).toMatchObject({ forUserId: "admin", forName: "Elshan" });

    expect(log.rows.filter((r) => r.action === "lead.assigned")).toHaveLength(7);
    expect(log.rows.filter((r) => r.action === "pool.distributed")[0]?.details).toMatchObject({
      total: 7,
      skipped: 0,
      users: 3,
    });
  });

  it("dağıtılan lead'in 'havuzda yeni lead' bildirimi herkesten kalkar", async () => {
    h.uow.state.territories = [{ countryCode: "TR", assignedUserId: "rep-1", fallbackUserId: null }];
    unwrap(await sp.vacations.start({ actor: REP1, endsOn: null }));
    unwrap(
      await sp.createLead.execute({
        source: "meta_form",
        platformLeadId: "p-1",
        fullName: "Tatil Lead",
        email: "tatil@example.com",
        country: "TR",
        actor: null,
      }),
    );
    expect(store.rows.filter((r) => r.type === "vacation_pool_lead").map((r) => r.userId)).toEqual(["rep-2", "rep-3"]);
    unwrap(await sp.territories.distributePool({ actor: ADMIN, userIds: ["rep-2"], dryRun: false }));
    expect(store.rows.filter((r) => r.type === "vacation_pool_lead").map((r) => r.userId)).toEqual(["rep-2"]);
  });

  it("bu arada üstlenilen lead atlanır ve sayılır", async () => {
    for (let i = 0; i < 4; i++) await poolLead();
    const taken = h.uow.state.leads[0]!.id;
    const racing: UnitOfWork = {
      run: (fn) =>
        h.uow.run((repos) => {
          const leads: Repositories["leads"] = {
            ...repos.leads,
            claimFromPool: async (id, userId, at) => (id === taken ? false : repos.leads.claimFromPool(id, userId, at)),
          };
          return fn({ ...repos, leads });
        }),
    };
    const late = createSalesPipeline({ ...deps(), uow: racing });
    const done = unwrap(
      await late.territories.distributePool({ actor: ADMIN, userIds: ["rep-1", "rep-2"], dryRun: false }),
    );
    expect(done).toMatchObject({ total: 3, skipped: 1 });
    expect(h.uow.state.leads.find((l) => l.id === taken)?.assignedUserId).toBeNull();
  });

  it("yöneticiler rastgele dağıtımda seçilemez; karışık seçimde hiçbir lead atanmaz (2026-12-17)", async () => {
    for (let i = 0; i < 3; i++) await poolLead();
    const team = {
      activeSalesUserIds: async () => ["rep-1", "rep-2", "mgr-1"],
      activeRepUserIds: async () => ["rep-1", "rep-2"],
    };
    const withReps = createSalesPipeline({ ...deps(), team });
    const mixed = await withReps.territories.distributePool({
      actor: ADMIN,
      userIds: ["rep-1", "mgr-1"],
      dryRun: false,
    });
    expect(!mixed.ok && mixed.error).toMatchObject({ code: "pool.user_is_manager", details: { userId: "mgr-1" } });
    expect(owners().size).toBe(0);
    const done = unwrap(
      await withReps.territories.distributePool({ actor: ADMIN, userIds: ["rep-1", "rep-2"], dryRun: false }),
    );
    expect(done.total).toBe(3);
    expect([...owners().keys()].sort()).toEqual(["rep-1", "rep-2"]);
  });

  it("havuz boşsa hiçbir şey yazılmaz, bildirim gitmez", async () => {
    const done = unwrap(await sp.territories.distributePool({ actor: ADMIN, userIds: ["rep-1"], dryRun: false }));
    expect(done).toEqual({ dryRun: false, total: 0, byUser: [], skipped: 0 });
    expect(store.rows).toEqual([]);
  });
});
