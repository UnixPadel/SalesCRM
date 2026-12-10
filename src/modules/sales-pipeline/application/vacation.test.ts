/** Satışçı tatili (2026-12-10): izinler, açık lead'leri bırakma, havuza düşen lead, ekip uyarısı, üstlenme yarışı. */
import { beforeEach, describe, expect, it } from "vitest";
import { unwrap } from "../../shared/kernel";
import type { Repositories, UnitOfWork } from "../domain";
import { ActionLog, InMemoryActionLogStore } from "./actionLog";
import { testDeps, type TestHarness } from "./fakes";
import { createSalesPipeline, type SalesPipeline } from "./index";
import { InMemoryNotificationStore, LeadNotifier, StaticUserDirectory } from "./notifications";

const ADMIN = { userId: "admin", isAdmin: true };
const REP1 = { userId: "rep-1", isAdmin: false };
const REP2 = { userId: "rep-2", isAdmin: false };
/** testDeps saati: 2026-03-01 13:00 İstanbul. */
const TODAY = "2026-03-01";

let h: TestHarness;
let sp: SalesPipeline;
let store: InMemoryNotificationStore;
let log: InMemoryActionLogStore;
let n = 0;

beforeEach(() => {
  h = testDeps();
  h.uow.state.territories = [{ countryCode: "TR", assignedUserId: "rep-1", fallbackUserId: "rep-2" }];
  store = new InMemoryNotificationStore();
  log = new InMemoryActionLogStore();
  const notifier = new LeadNotifier({
    uow: h.uow,
    notifications: store,
    email: null,
    users: new StaticUserDirectory([
      { id: "rep-1", name: "Elshan", email: "rep1@example.com" },
      { id: "rep-2", name: "Ayla", email: "rep2@example.com" },
      { id: "rep-3", name: "Mert", email: "rep3@example.com" },
    ]),
    clock: h.clock,
    ids: h.ids,
    logger: h.logger,
    publicBaseUrl: "",
    salesTeam: async () => ["rep-1", "rep-2", "rep-3"],
  });
  const actions = new ActionLog({ store: log, uow: h.uow, clock: h.clock, ids: h.ids, logger: h.logger });
  sp = createSalesPipeline({
    ...h,
    events: notifier,
    poolAlerts: notifier,
    actions,
    team: { activeSalesUserIds: async () => ["rep-1", "rep-2", "rep-3"] },
  });
  n = 0;
});

const formLead = async () =>
  unwrap(
    await sp.createLead.execute({
      source: "meta_form",
      platformLeadId: `p-${++n}`,
      fullName: `Form Lead ${n}`,
      email: `form${n}@example.com`,
      country: "TR",
      actor: null,
    }),
  ).lead;

const ownLead = async (actor = REP1) =>
  unwrap(
    await sp.createLead.execute({
      source: "manual",
      fullName: `Elle ${++n}`,
      email: `elle${n}@example.com`,
      country: "TR",
      actor,
    }),
  ).lead;

describe("izinler", () => {
  it("kişi kendini tatile alır; başka satışçıyı yalnız yönetici", async () => {
    const mine = unwrap(await sp.vacations.start({ actor: REP1, endsOn: "2026-03-08" }));
    expect(mine.status).toMatchObject({ userId: "rep-1", active: true, endsOn: "2026-03-08", setBy: "rep-1" });

    const other = await sp.vacations.start({ actor: REP1, userId: "rep-2", endsOn: null });
    expect(!other.ok && other.error.code).toBe("vacation.forbidden");
    const otherEnd = await sp.vacations.end({ actor: REP1, userId: "rep-2" });
    expect(!otherEnd.ok && otherEnd.error.code).toBe("vacation.forbidden");

    const byAdmin = unwrap(await sp.vacations.start({ actor: ADMIN, userId: "rep-2", endsOn: null }));
    expect(byAdmin.status).toMatchObject({ userId: "rep-2", active: true, endsOn: null, setBy: "admin" });

    const notSales = await sp.vacations.start({ actor: ADMIN, userId: "viewer-9", endsOn: null });
    expect(!notSales.ok && notSales.error.code).toBe("vacation.not_sales");

    expect((await sp.vacations.active()).map((v) => v.userId).sort()).toEqual(["rep-1", "rep-2"]);
  });

  it("geçmiş tarih reddedilir; tarih değişince başlangıç korunur ve 'güncellendi' yazılır", async () => {
    const past = await sp.vacations.start({ actor: REP1, endsOn: "2026-02-28" });
    expect(!past.ok && past.error.code).toBe("vacation.date_past");

    const first = unwrap(await sp.vacations.start({ actor: REP1, endsOn: TODAY }));
    h.clock.advance(60_000);
    const second = unwrap(await sp.vacations.start({ actor: REP1, endsOn: null }));
    expect(second.status.startedAt).toEqual(first.status.startedAt);
    expect(log.rows.map((r) => r.action)).toEqual(["vacation.started", "vacation.updated"]);
    expect(log.rows[0]).toMatchObject({ targetType: "user", targetId: "rep-1" });
  });

  it("bitirmek iki kez basılsa da hata vermez; günlüğe bir kez yazılır", async () => {
    unwrap(await sp.vacations.start({ actor: REP1, endsOn: null }));
    expect(unwrap(await sp.vacations.end({ actor: REP1 })).active).toBe(false);
    expect(unwrap(await sp.vacations.end({ actor: REP1 })).active).toBe(false);
    expect(log.rows.filter((r) => r.action === "vacation.ended")).toHaveLength(1);
    expect(await sp.vacations.active()).toEqual([]);
  });
});

describe("yeni lead ortak havuza düşer", () => {
  it("tatildeki sahibin lead'i yedeğe gitmez, havuza düşer; ekip (tatildekiler hariç) haber alır", async () => {
    unwrap(await sp.vacations.start({ actor: REP1, endsOn: "2026-03-05" }));
    unwrap(await sp.vacations.start({ actor: ADMIN, userId: "rep-3", endsOn: null }));
    const lead = await formLead();
    expect(lead.assignedUserId).toBeNull();
    const pooled = store.rows.filter((r) => r.type === "vacation_pool_lead");
    expect(pooled.map((r) => r.userId)).toEqual(["rep-2"]);
    expect(pooled[0]).toMatchObject({ leadId: lead.id });
    expect(JSON.parse(pooled[0]!.body)).toMatchObject({ forUserId: "rep-1", forName: "Elshan" });
  });

  it("tatil bitince (bitiş günü geçince) lead yine sahibine gider", async () => {
    unwrap(await sp.vacations.start({ actor: REP1, endsOn: TODAY }));
    expect((await formLead()).assignedUserId).toBeNull();
    h.clock.advance(24 * 3600_000);
    expect((await formLead()).assignedUserId).toBe("rep-1");
  });

  it("tatildeki kişinin elle açtığı lead kendisinde kalır", async () => {
    unwrap(await sp.vacations.start({ actor: REP1, endsOn: null }));
    expect((await ownLead()).assignedUserId).toBe("rep-1");
    expect(store.rows.filter((r) => r.type === "vacation_pool_lead")).toEqual([]);
  });

  it("üstlenilince öbürlerinin 'havuzda yeni lead' bildirimi kalkar", async () => {
    unwrap(await sp.vacations.start({ actor: REP1, endsOn: null }));
    const lead = await formLead();
    expect(store.rows.filter((r) => r.type === "vacation_pool_lead").map((r) => r.userId)).toEqual(["rep-2", "rep-3"]);
    unwrap(await sp.assignLead.execute({ leadId: lead.id, toUserId: "rep-2", actor: REP2 }));
    expect(store.rows.filter((r) => r.type === "vacation_pool_lead").map((r) => r.userId)).toEqual(["rep-2"]);
  });
});

describe("açık lead'leri havuza bırakma", () => {
  it("yalnız açık lead'ler bırakılır; ekip tek özet bildirim alır; kutu işaretsizse dokunulmaz", async () => {
    const a = await ownLead();
    const b = await ownLead();
    const won = await ownLead();
    // Kapanmış lead bırakılmaz.
    h.uow.state.leads.find((l) => l.id === won.id)!.currentStage = "WON";
    expect(unwrap(await sp.vacations.status(REP1)).openLeadCount).toBe(2);

    const kept = unwrap(await sp.vacations.start({ actor: REP1, endsOn: null }));
    expect(kept.released).toBe(0);
    expect(store.rows.filter((r) => r.type === "vacation_pool_released")).toEqual([]);

    const r = unwrap(await sp.vacations.start({ actor: REP1, endsOn: null, releaseOpenLeads: true }));
    expect(r.released).toBe(2);
    expect(r.status.openLeadCount).toBe(0);
    const owners = new Map(h.uow.state.leads.map((l) => [l.id, l.assignedUserId]));
    expect(owners.get(a.id)).toBeNull();
    expect(owners.get(b.id)).toBeNull();
    const summary = store.rows.filter((r) => r.type === "vacation_pool_released");
    expect(summary.map((x) => x.userId)).toEqual(["rep-2", "rep-3"]);
    expect(summary[0]).toMatchObject({ leadId: null });
    expect(JSON.parse(summary[0]!.body)).toEqual({ forUserId: "rep-1", forName: "Elshan", count: 2 });
    expect(owners.get(won.id)).toBe("rep-1");
    expect(log.rows.filter((x) => x.action === "lead.assigned")).toHaveLength(2);
  });
});

describe("süre dolumu", () => {
  it("bitiş günü geçen tatil silinir, günlüğe otomatik yazılır, kişiye haber gider", async () => {
    unwrap(await sp.vacations.start({ actor: REP1, endsOn: TODAY }));
    unwrap(await sp.vacations.start({ actor: REP2, endsOn: null }));
    expect(await sp.vacations.expire()).toBe(0);
    h.clock.advance(24 * 3600_000);
    expect(await sp.vacations.expire()).toBe(1);
    expect((await sp.vacations.active()).map((v) => v.userId)).toEqual(["rep-2"]);
    const ended = log.rows.filter((r) => r.action === "vacation.ended");
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ actorUserId: "rep-1", targetId: "rep-1" });
    expect(store.rows.filter((r) => r.type === "vacation_ended").map((r) => r.userId)).toEqual(["rep-1"]);
  });
});

describe("havuzdan üstlenme yarışı", () => {
  it("aynı anda üstlenen ikinci kişi 'az önce üstlenildi' alır, ilkinin üstüne yazmaz", async () => {
    const lead = unwrap(
      await sp.createLead.execute({
        source: "manual",
        fullName: "Havuz",
        email: "havuz@example.com",
        country: "DE",
        actor: ADMIN,
        assignedUserId: null,
      }),
    ).lead;
    // Üstlenme denetimi ile yazma arasında başkası almış gibi: koşullu güncelleme tutmaz.
    let taken = false;
    const racing: UnitOfWork = {
      run: (fn) =>
        h.uow.run((repos) => {
          const leads: Repositories["leads"] = {
            ...repos.leads,
            findById: async (id) => {
              const l = await repos.leads.findById(id);
              return l && taken ? { ...l, assignedUserId: "rep-2" } : l;
            },
            claimFromPool: async () => {
              taken = true;
              return false;
            },
          };
          return fn({ ...repos, leads });
        }),
    };
    const late = createSalesPipeline({ ...h, uow: racing });
    const r = await late.assignLead.execute({ leadId: lead.id, toUserId: "rep-1", actor: REP1 });
    expect(!r.ok && r.error.code).toBe("assign.already_taken");
    expect(!r.ok && r.error.details).toMatchObject({ ownerId: "rep-2" });
    expect(h.uow.state.leads.find((l) => l.id === lead.id)?.assignedUserId).toBeNull();
  });
});
