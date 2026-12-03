import { beforeEach, describe, expect, it } from "vitest";
import { unwrap } from "../../shared/kernel";
import { testDeps, type TestHarness } from "./fakes";
import { createSalesPipeline, type SalesPipeline } from "./index";

/** A4 (kayıp açıklaması ve kayıp kontrolü) ve A5 (ilk yanıt süresi) uygulama katmanı. */
const ADMIN = { userId: "admin", isAdmin: true };
const REP = { userId: "rep-1", isAdmin: false };
const REP2 = { userId: "rep-2", isAdmin: false };
const H = 3_600_000;

let h: TestHarness;
let sp: SalesPipeline;
let n = 0;

const lead = async (over: Record<string, unknown> = {}) =>
  unwrap(
    await sp.createLead.execute({
      source: "manual",
      fullName: `Lead ${++n}`,
      email: `lead${n}@example.com`,
      country: "TR",
      actor: ADMIN,
      assignedUserId: "rep-1",
      // Reklam kaynaklarında platform kimliği zorunlu.
      platformLeadId: over["source"] && over["source"] !== "manual" ? `pl-${n}` : null,
      ...over,
    }),
  ).lead;

beforeEach(() => {
  h = testDeps();
  sp = createSalesPipeline(h);
  n = 0;
});

describe("Kaybedildi açıklaması (A4)", () => {
  it("arayüz isteğinde açıklamasız LOST reddedilir; içe aktarım yolu eskisi gibi", async () => {
    const l = await lead();
    const ui = { leadId: l.id, target: "LOST" as const, actor: REP, lostReasonCode: "competitor" };
    const missing = await sp.changeLeadStage.execute({ ...ui, requireLostNote: true });
    expect(!missing.ok && missing.error.code).toBe("stage.note_required");
    const done = unwrap(await sp.changeLeadStage.execute({ ...ui, requireLostNote: true, lostNote: " Rakibi seçti " }));
    expect(done.events[0]?.lostNote).toBe("Rakibi seçti");

    const imported = await lead();
    const plain = await sp.changeLeadStage.execute({ ...ui, leadId: imported.id });
    expect(plain.ok).toBe(true);
  });
});

describe("Kayıp kontrolü raporu (A4)", () => {
  it("yalnız yönetici; çelişkili kayıtlar kuralıyla listelenir", async () => {
    const noContact = await lead();
    const ok = await lead();
    unwrap(await sp.logContact.execute({ leadId: ok.id, actor: REP, type: "call", outcome: "reply_received" }));
    for (const l of [noContact, ok]) {
      unwrap(
        await sp.changeLeadStage.execute({
          leadId: l.id,
          target: "LOST",
          actor: REP,
          lostReasonCode: "competitor",
          lostNote: "Rakip",
          requireLostNote: true,
        }),
      );
    }
    const denied = await sp.reports.lostCheck({ actor: REP });
    expect(!denied.ok && denied.error.code).toBe("report.forbidden");
    const r = unwrap(await sp.reports.lostCheck({ actor: ADMIN }));
    expect(r.lostTotal).toBe(2);
    expect(r.rows).toEqual([
      expect.objectContaining({ leadId: noContact.id, rules: ["no_contact"], note: "Rakip", userId: "rep-1" }),
    ]);
    expect(unwrap(await sp.reports.lostCheck({ actor: ADMIN, owner: "rep-2" })).lostTotal).toBe(0);
    const bad = await sp.reports.lostCheck({ actor: ADMIN, from: "2026-13-01" });
    expect(!bad.ok && bad.error.code).toBe("report.range");
  });
});

describe("İlk yanıt süresi raporu (A5)", () => {
  it("süre temasın girildiği andan: geçmiş saat seçmek süreyi kısaltmaz", async () => {
    const l = await lead({ source: "meta_form" });
    h.clock.advance(30 * H);
    // Satışçı temas saatini lead'in geldiği ana çekiyor; rapor yine girildiği anı (30 saat sonra) kullanır.
    unwrap(
      await sp.logContact.execute({
        leadId: l.id,
        actor: REP,
        type: "call",
        outcome: "reply_received",
        occurredAt: new Date(l.createdAt.getTime() + 60_000),
      }),
    );
    const r = unwrap(await sp.reports.response({ actor: ADMIN }));
    expect(r.total).toMatchObject({ leads: 1, responded: 1, avgHours: 30, within24: 0, rate24: 0 });
  });

  it("satışçı yalnız kendi satırını görür; havuz ve başkasının lead'i girmez", async () => {
    await lead();
    await lead({ assignedUserId: "rep-2" });
    await lead({ assignedUserId: null });
    const mine = unwrap(await sp.reports.response({ actor: REP }));
    expect(mine.rows.map((r) => [r.ownerId, r.leads])).toEqual([["rep-1", 1]]);
    expect(mine.scope.repScoped).toBe(true);
    const other = unwrap(await sp.reports.response({ actor: REP2 }));
    expect(other.rows.map((r) => [r.ownerId, r.leads])).toEqual([["rep-2", 1]]);
    const all = unwrap(await sp.reports.response({ actor: ADMIN }));
    expect(all.total.leads).toBe(3);
  });

  it("kaynak ve tarih süzgeci; eski aktarım lead'leri ve aktarılan temaslar sayılmaz", async () => {
    const web = await lead({ source: "web_form" });
    await lead({ source: "meta_form" });
    await lead({ source: "import", platformLeadId: "excel:satis:9" });
    unwrap(await sp.logContact.execute({ leadId: web.id, actor: REP, type: "email", outcome: "awaiting_reply" }));
    const bySource = unwrap(await sp.reports.response({ actor: ADMIN, source: "web_form" }));
    expect(bySource.total).toMatchObject({ leads: 1, responded: 1 });
    expect(unwrap(await sp.reports.response({ actor: ADMIN })).total.leads).toBe(2);
    expect(unwrap(await sp.reports.response({ actor: ADMIN, from: "2027-01-01" })).total.leads).toBe(0);

    const viaImport = await lead({ source: "meta_form" });
    h.uow.state.activities.push({
      ...h.uow.state.activities[0]!,
      id: "imp-1",
      leadId: viaImport.id,
      legacyId: "excel:temas:1",
      createdByUserId: "import",
    });
    h.uow.state.activityRecordedAt?.set("imp-1", viaImport.createdAt);
    const r = unwrap(await sp.reports.response({ actor: ADMIN, source: "meta_form" }));
    expect(r.total).toMatchObject({ leads: 2, responded: 0, waiting: 2 });
  });

  it("sayıdan açılan liste raporla aynı lead'leri verir (rsp süzgeci)", async () => {
    const answered = await lead({ source: "web_form" });
    const waiting = await lead({ source: "meta_form" });
    await lead({ source: "import", platformLeadId: "excel:satis:9" });
    unwrap(await sp.logContact.execute({ leadId: answered.id, actor: REP, type: "email", outcome: "awaiting_reply" }));
    const { total } = unwrap(await sp.reports.response({ actor: ADMIN }));
    const ids = async (response: "leads" | "responded" | "waiting") =>
      (await sp.queries.list({ actor: ADMIN, response })).map((l) => l.id).sort();
    expect(await ids("leads")).toHaveLength(total.leads);
    expect(await ids("leads")).toEqual([answered.id, waiting.id].sort());
    expect(await ids("responded")).toEqual([answered.id]);
    expect(await ids("waiting")).toEqual([waiting.id]);
  });
});
