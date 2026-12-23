/** Toplu işlem (2026-12-22): aşama, geri al, sorumlu; yetki, atlama nedenleri, kısmi başarı, tek özet bildirim. */
import { beforeEach, describe, expect, it } from "vitest";
import { unwrap } from "../../shared/kernel";
import type { Repositories, StageCode, UnitOfWork } from "../domain";
import { ActionLog, InMemoryActionLogStore } from "./actionLog";
import { BULK_STAGE_MAX } from "./bulkLeads";
import { testDeps, type TestHarness } from "./fakes";
import { createSalesPipeline, type SalesPipeline } from "./index";
import { InMemoryNotificationStore, LeadNotifier, StaticUserDirectory } from "./notifications";

const ADMIN = { userId: "admin", isAdmin: true };
const REP1 = { userId: "rep-1", isAdmin: false };
const LOST = { target: "LOST" as const, lostReasonCode: "no_response", lostNote: "Üç kez arandı" };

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
  team: { activeSalesUserIds: async () => ["admin", "rep-1", "rep-2"] },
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
  });
  sp = createSalesPipeline(deps());
  n = 0;
});

const newLead = async (owner: string | null, stage?: StageCode): Promise<string> => {
  const { lead } = unwrap(
    await sp.createLead.execute({
      source: "manual",
      fullName: `Toplu ${++n}`,
      email: `toplu${n}@example.com`,
      country: "DE",
      actor: ADMIN,
      assignedUserId: owner,
    }),
  );
  if (stage) {
    unwrap(
      await sp.changeLeadStage.execute({
        leadId: lead.id,
        target: stage,
        actor: ADMIN,
        value: stage === "WON" ? { amount: 100, currency: "EUR" } : null,
        lostReasonCode: "no_response",
      }),
    );
  }
  return lead.id;
};
const lead = (id: string) => h.uow.state.leads.find((l) => l.id === id)!;

describe("toplu aşama değişikliği", () => {
  it("satışçı kendi ve havuz lead'lerini Kaybedildi yapar; başkasının ve kapanmış lead atlanır", async () => {
    const own = await newLead("rep-1");
    const pool = await newLead(null);
    const other = await newLead("rep-2");
    const won = await newLead("rep-1", "WON");
    log.rows.length = 0;
    const r = unwrap(
      await sp.bulk.changeStage({
        ...LOST,
        leadIds: [own, pool, own, other, won, "yok"],
        actor: REP1,
        requireLostNote: true,
        requireContact: true,
      }),
    );
    expect(r.done.map((d) => d.leadId)).toEqual([own, pool]);
    expect(r.skipped).toEqual([
      { leadId: other, code: "lead.forbidden" },
      { leadId: won, code: "stage.terminal" },
      { leadId: "yok", code: "not_found" },
    ]);
    expect(lead(own).currentStage).toBe("LOST");
    expect(lead(pool)).toMatchObject({ currentStage: "LOST", assignedUserId: "rep-1" });
    expect(lead(other).currentStage).toBe("NEW");
    const events = h.uow.state.events.filter((e) => e.stageCode === "LOST" && !e.undoneAt);
    expect(events.map((e) => [e.lostReasonCode, e.lostNote])).toEqual([
      ["no_response", "Üç kez arandı"],
      ["no_response", "Üç kez arandı"],
    ]);
    const rows = log.rows.filter((x) => x.action === "stage.changed");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.details).toMatchObject({ from: "NEW", to: "LOST", bulk: true });
  });

  it("neden ya da zorunlu açıklama yoksa istek reddedilir, hiçbir lead değişmez", async () => {
    const id = await newLead("rep-1");
    const noReason = await sp.bulk.changeStage({ leadIds: [id], target: "LOST", actor: ADMIN });
    expect(!noReason.ok && noReason.error.code).toBe("stage.reason_required");
    const noNote = await sp.bulk.changeStage({
      ...LOST,
      lostNote: " ",
      leadIds: [id],
      actor: REP1,
      requireLostNote: true,
    });
    expect(!noNote.ok && noNote.error.code).toBe("stage.note_required");
    expect(lead(id).currentStage).toBe("NEW");
  });

  it("yönetici de geri çekemez: ilerideki lead atlanır", async () => {
    const ahead = await newLead("rep-1", "PROPOSAL");
    const lost = await newLead("rep-1", "LOST");
    const fresh = await newLead("rep-1");
    const r = unwrap(await sp.bulk.changeStage({ leadIds: [ahead, lost, fresh], target: "CONTACTED", actor: ADMIN }));
    expect(r.done.map((d) => d.leadId)).toEqual([fresh]);
    expect(r.skipped.map((s) => s.code)).toEqual(["stage.backward", "stage.terminal"]);
    expect(lead(ahead).currentStage).toBe("PROPOSAL");
    expect(lead(lost).currentStage).toBe("LOST");
  });

  it("temas kaydı olmayan lead satışçıda atlanır, temaslı olan taşınır", async () => {
    const silent = await newLead("rep-1");
    const talked = await newLead("rep-1");
    unwrap(
      await sp.logContact.execute({
        leadId: talked,
        type: "email",
        outcome: "awaiting_reply",
        actor: REP1,
      } as Parameters<typeof sp.logContact.execute>[0]),
    );
    const r = unwrap(
      await sp.bulk.changeStage({ leadIds: [silent, talked], target: "PROPOSAL", actor: REP1, requireContact: true }),
    );
    expect(r.done.map((d) => d.leadId)).toEqual([talked]);
    expect(r.skipped).toEqual([{ leadId: silent, code: "stage.contact_required" }]);
  });

  it("Üzerinde çalışılıyor durumla gelir; geri al aşamayı ve eski durumu geri getirir", async () => {
    const a = await newLead("rep-1", "CONTACTED");
    const b = await newLead("rep-1", "CONTACTED");
    unwrap(await sp.setCustomerStatus.execute({ leadId: b, status: "collecting_prices", actor: ADMIN }));
    const r = unwrap(
      await sp.bulk.changeStage({
        leadIds: [a, b],
        target: "QUALIFIED",
        customerStatus: "interested",
        actor: ADMIN,
      }),
    );
    expect(r.done.map((d) => d.previousStatus)).toEqual([null, "collecting_prices"]);
    expect([a, b].map((id) => [lead(id).currentStage, lead(id).customerStatus])).toEqual([
      ["QUALIFIED", "interested"],
      ["QUALIFIED", "interested"],
    ]);
    expect(unwrap(await sp.bulk.undo({ items: r.done, actor: ADMIN })).done).toEqual([a, b]);
    expect([a, b].map((id) => [lead(id).currentStage, lead(id).customerStatus])).toEqual([
      ["CONTACTED", null],
      ["CONTACTED", "collecting_prices"],
    ]);
    const bad = await sp.bulk.changeStage({
      leadIds: [a],
      target: "QUALIFIED",
      customerStatus: "not_interested",
      actor: ADMIN,
    });
    expect(!bad.ok && bad.error.code).toBe("lead.customer_status");
  });

  it("geri al: arada yeniden değişen ve başkasının değiştirdiği lead'e dokunmaz; süre dolunca reddeder", async () => {
    const a = await newLead("rep-1");
    const b = await newLead("rep-1");
    const r = unwrap(await sp.bulk.changeStage({ leadIds: [a, b], target: "CONTACTED", actor: ADMIN }));
    unwrap(await sp.changeLeadStage.execute({ leadId: b, target: "PROPOSAL", actor: ADMIN }));
    const denied = unwrap(await sp.bulk.undo({ items: r.done, actor: REP1 }));
    expect(denied.skipped.map((s) => s.code)).toEqual(["undo.not_owner", "undo.stale"]);
    const undone = unwrap(await sp.bulk.undo({ items: r.done, actor: ADMIN }));
    expect(undone).toEqual({ done: [a], skipped: [{ leadId: b, code: "undo.stale" }] });
    expect(lead(a).currentStage).toBe("NEW");
    expect(lead(b).currentStage).toBe("PROPOSAL");

    const late = unwrap(await sp.bulk.changeStage({ leadIds: [a], target: "CONTACTED", actor: ADMIN }));
    h.clock.advance(11 * 60_000);
    expect(unwrap(await sp.bulk.undo({ items: late.done, actor: ADMIN })).skipped).toEqual([
      { leadId: a, code: "undo.expired" },
    ]);
  });

  it("bir lead'de beklenmeyen hata ötekileri durdurmaz", async () => {
    const a = await newLead("rep-1");
    const broken = await newLead("rep-1");
    const c = await newLead("rep-1");
    const uow: UnitOfWork = {
      run: (fn) =>
        h.uow.run((repos) => {
          const leads: Repositories["leads"] = {
            ...repos.leads,
            findById: async (id) => {
              if (id === broken) throw new Error("bağlantı koptu");
              return repos.leads.findById(id);
            },
          };
          return fn({ ...repos, leads });
        }),
    };
    const flaky = createSalesPipeline({ ...deps(), uow });
    const r = unwrap(await flaky.bulk.changeStage({ ...LOST, leadIds: [a, broken, c], actor: ADMIN }));
    expect(r.done.map((d) => d.leadId)).toEqual([a, c]);
    expect(r.skipped).toEqual([{ leadId: broken, code: "internal" }]);
  });

  it("Kazanıldı, boş seçim ve sınırı aşan istek reddedilir", async () => {
    const id = await newLead("rep-1");
    const code = async (over: Partial<Parameters<typeof sp.bulk.changeStage>[0]>) => {
      const r = await sp.bulk.changeStage({ ...LOST, leadIds: [id], actor: ADMIN, ...over });
      return r.ok ? null : r.error.code;
    };
    expect(await code({ target: "WON" })).toBe("bulk.target");
    expect(await code({ target: "NEW" })).toBe("bulk.target");
    expect(await code({ leadIds: [] })).toBe("bulk.empty");
    expect(await code({ leadIds: "x" })).toBe("bulk.empty");
    expect(await code({ leadIds: Array.from({ length: BULK_STAGE_MAX + 1 }, (_, i) => `l${i}`) })).toBe(
      "bulk.too_many",
    );
    expect(lead(id).currentStage).toBe("NEW");
  });
});

describe("toplu müşteri durumu", () => {
  const LOST_INFO = { reasonCode: "not_interested", note: "Vazgeçti" };
  const state = (id: string) => [lead(id).currentStage, lead(id).customerStatus];

  it("olumlu durum gerideki lead'i taşır, ilerideki ve kapanmış lead'de yalnız durumu yazar; geri al hepsini döndürür", async () => {
    const fresh = await newLead("rep-1");
    const ahead = await newLead("rep-1", "PROPOSAL");
    const won = await newLead("rep-1", "WON");
    const same = await newLead("rep-1", "QUALIFIED");
    for (const id of [ahead, same]) {
      const status = id === same ? "interested" : "collecting_prices";
      unwrap(await sp.setCustomerStatus.execute({ leadId: id, status, actor: ADMIN }));
    }
    log.rows.length = 0;
    const r = unwrap(
      await sp.bulk.changeStatus({ leadIds: [fresh, ahead, won, same, "yok"], status: "interested", actor: ADMIN }),
    );
    expect(r.skipped).toEqual([
      { leadId: same, code: "bulk.same_status" },
      { leadId: "yok", code: "not_found" },
    ]);
    expect([fresh, ahead, won].map(state)).toEqual([
      ["QUALIFIED", "interested"],
      ["PROPOSAL", "interested"],
      ["WON", "interested"],
    ]);
    expect(r.done.map((d) => [d.leadId, d.changeId === null, d.previousStatus])).toEqual([
      [fresh, false, null],
      [ahead, true, "collecting_prices"],
      [won, true, null],
    ]);
    // Günlükte durum ve aşama ayrı işlemler: yalnız durumu değişen lead'ler aşama satırının altında kaybolmaz.
    const batches = (action: string) =>
      new Set(log.rows.filter((x) => x.action === action).map((x) => String(x.details["batchId"]).split(":")[0]));
    expect(log.rows.filter((x) => x.action === "lead.status_changed")).toHaveLength(3);
    expect([batches("lead.status_changed"), batches("stage.changed")]).toEqual([
      new Set(["status"]),
      new Set(["status-stage"]),
    ]);

    // Arada durumu yeniden değişen lead'e dokunulmaz.
    unwrap(await sp.setCustomerStatus.execute({ leadId: won, status: "buyer_ready", actor: ADMIN }));
    const undone = unwrap(await sp.bulk.undo({ items: r.done, actor: ADMIN }));
    expect(undone).toEqual({ done: [fresh, ahead], skipped: [{ leadId: won, code: "bulk.status_stale" }] });
    expect([fresh, ahead, won].map(state)).toEqual([
      ["NEW", null],
      ["PROPOSAL", "collecting_prices"],
      ["WON", "buyer_ready"],
    ]);
  });

  it("İlgisiz: neden ya da not eksikse hiçbir lead değişmez; tamamsa açık lead Kaybedildi olur", async () => {
    const closed = await newLead("rep-1", "LOST");
    const open = await newLead("rep-1");
    const ask = (lost: { reasonCode: string | null; note: string | null } | null) =>
      sp.bulk.changeStatus({ leadIds: [closed, open], status: "not_interested", actor: REP1, lost });
    const noReason = await ask(null);
    expect(!noReason.ok && noReason.error.code).toBe("stage.reason_required");
    const noNote = await ask({ ...LOST_INFO, note: "" });
    expect(!noNote.ok && noNote.error.code).toBe("stage.note_required");
    expect([closed, open].map(state)).toEqual([
      ["LOST", null],
      ["NEW", null],
    ]);
    const r = unwrap(await ask(LOST_INFO));
    expect([closed, open].map(state)).toEqual([
      ["LOST", "not_interested"],
      ["LOST", "not_interested"],
    ]);
    expect(unwrap(await sp.bulk.undo({ items: r.done, actor: REP1 })).skipped).toEqual([]);
    expect([closed, open].map(state)).toEqual([
      ["LOST", null],
      ["NEW", null],
    ]);
  });

  it("satışçı: başkasının ve iletişim kaydı olmayan lead'i atlanır; havuz lead'i kendisine geçer", async () => {
    const other = await newLead("rep-2");
    const silent = await newLead("rep-1");
    const pool = await newLead(null, "QUALIFIED");
    const r = unwrap(
      await sp.bulk.changeStatus({ leadIds: [other, silent, pool], status: "project_phase", actor: REP1 }),
    );
    expect(r.done.map((d) => d.leadId)).toEqual([pool]);
    expect(r.skipped).toEqual([
      { leadId: other, code: "lead.forbidden" },
      { leadId: silent, code: "stage.contact_required" },
    ]);
    expect(state(silent)).toEqual(["NEW", null]);
    expect(lead(pool).assignedUserId).toBe("rep-1");
  });

  it("durum boşaltılabilir; listede olmayan ve hiç verilmeyen durum reddedilir", async () => {
    const id = await newLead("rep-1", "QUALIFIED");
    unwrap(await sp.setCustomerStatus.execute({ leadId: id, status: "interested", actor: ADMIN }));
    for (const status of ["yok", undefined]) {
      const bad = await sp.bulk.changeStatus({ leadIds: [id], status, actor: ADMIN });
      expect(!bad.ok && bad.error.code).toBe("lead.customer_status");
    }
    unwrap(await sp.bulk.changeStatus({ leadIds: [id], status: null, actor: ADMIN }));
    expect(state(id)).toEqual(["QUALIFIED", null]);
  });
});

describe("toplu sorumlu değişikliği", () => {
  it("yalnız yönetici; hedef aktif satış kullanıcısı olmalı", async () => {
    const id = await newLead("rep-1");
    const rep = await sp.bulk.assign({ leadIds: [id], toUserId: "rep-2", actor: REP1 });
    expect(!rep.ok && rep.error.code).toBe("admin_only");
    const stranger = await sp.bulk.assign({ leadIds: [id], toUserId: "viewer", actor: ADMIN });
    expect(!stranger.ok && stranger.error.code).toBe("pool.user_not_sales");
    expect(lead(id).assignedUserId).toBe("rep-1");
  });

  it("havuzdan ve başkasından verir; kişi lead başına değil tek özet bildirim alır", async () => {
    const a = await newLead("rep-1");
    const b = await newLead(null);
    const mine = await newLead("rep-2");
    store.rows.length = 0;
    log.rows.length = 0;
    const r = unwrap(await sp.bulk.assign({ leadIds: [a, b, mine, "yok"], toUserId: "rep-2", actor: ADMIN }));
    expect(r).toEqual({
      done: [a, b],
      skipped: [
        { leadId: mine, code: "bulk.same_owner" },
        { leadId: "yok", code: "not_found" },
      ],
    });
    expect([a, b].map((id) => lead(id).assignedUserId)).toEqual(["rep-2", "rep-2"]);
    expect(store.rows.map((x) => [x.userId, x.type])).toEqual([["rep-2", "leads_assigned"]]);
    expect(JSON.parse(store.rows[0]!.body)).toMatchObject({ count: 2, forUserId: "admin", forName: "Elshan" });
    const batchId = log.rows[0]!.details["batchId"];
    expect(batchId).toMatch(/^assign:rep-2:/);
    expect(log.rows.map((x) => x.details)).toEqual([
      { from: "rep-1", to: "rep-2", bulk: true, batchId },
      { from: null, to: "rep-2", bulk: true, batchId },
    ]);
  });

  it("havuza bırakır; kendine alan yöneticiye bildirim gitmez", async () => {
    const a = await newLead("rep-1");
    store.rows.length = 0;
    unwrap(await sp.bulk.assign({ leadIds: [a], toUserId: null, actor: ADMIN }));
    expect(lead(a).assignedUserId).toBeNull();
    unwrap(await sp.bulk.assign({ leadIds: [a], toUserId: "admin", actor: ADMIN }));
    expect(lead(a).assignedUserId).toBe("admin");
    expect(store.rows).toEqual([]);
  });
});
