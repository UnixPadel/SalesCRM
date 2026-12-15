import { beforeEach, describe, expect, it } from "vitest";
import { unwrap } from "../../shared/kernel";
import { testDeps, type TestHarness } from "./fakes";
import { createSalesPipeline, type SalesPipeline } from "./index";

/**
 * Lead temizliği (2026-12-15): açık kalan lead'in tarihli sonraki adımı olmalı (`policy.requireNextStep`). Dönüş
 * vermemiş lead'de sonraki adımı dönüş zinciri hatırlatır; yönetici muaftır.
 */
const REP = { userId: "rep-1", isAdmin: false };
const ADMIN = { userId: "admin-1", isAdmin: true };

let h: TestHarness;
let sp: SalesPipeline;

// Aynı e-postayla ikinci elle lead açılmaz (2026-11): her lead kendi adresiyle.
let seq = 0;
const newLead = async () =>
  unwrap(
    await sp.createLead.execute({
      source: "manual",
      fullName: "Sonraki Adım",
      email: `adim${++seq}@example.com`,
      country: "TR",
      actor: REP,
    }),
  ).lead;

const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);
const base = { actor: REP, type: "call" as const, outcome: "reply_received" as const, note: "Konuşuldu" };

beforeEach(() => {
  h = testDeps();
  sp = createSalesPipeline({ ...h, policy: { repsEditProducts: false, requireNextStep: true } });
});

describe("Sonraki adım kuralı", () => {
  it("açık kalan lead'de açık iş yoksa sonraki takip zorunlu", async () => {
    const lead = await newLead();
    expect(code(await sp.logContact.execute({ ...base, leadId: lead.id }))).toBe("contact.next_required");
    expect(h.uow.state.contactLogs).toHaveLength(0);
    const ok = await sp.logContact.execute({
      ...base,
      leadId: lead.id,
      next: { type: "call", dueAt: new Date("2026-03-04T07:00:00Z") },
    });
    expect(code(ok)).toBe("ok");
  });

  it("başka açık iş kalıyorsa sonraki takip gerekmez", async () => {
    const lead = await newLead();
    unwrap(
      await sp.addActivity.execute({
        leadId: lead.id,
        type: "meeting",
        dueAt: new Date("2026-03-10T07:00:00Z"),
        actor: REP,
      }),
    );
    expect(code(await sp.logContact.execute({ ...base, leadId: lead.id }))).toBe("ok");
  });

  it("tamamlanan plan tek açık işse yeni takip gerekir", async () => {
    const lead = await newLead();
    const plan = unwrap(
      await sp.addActivity.execute({
        leadId: lead.id,
        type: "call",
        dueAt: new Date("2026-03-01T07:00:00Z"),
        actor: REP,
      }),
    );
    expect(code(await sp.logContact.execute({ ...base, leadId: lead.id, activityId: plan.id }))).toBe(
      "contact.next_required",
    );
  });

  it("Kaybedildi ve Teklif hedefinde sonraki takip aranmaz", async () => {
    const lost = await newLead();
    const r = await sp.logContact.execute({
      ...base,
      leadId: lost.id,
      outcome: "negative",
      customerStatus: "not_interested",
      stage: { target: "LOST", lostReasonCode: "competitor", lostNote: "Başka firmayla anlaştı" },
    });
    expect(code(r)).toBe("ok");
    const prop = await newLead();
    const p = await sp.logContact.execute({
      ...base,
      leadId: prop.id,
      outcome: "proposal_sent",
      stage: { target: "PROPOSAL" },
    });
    expect(code(p)).toBe("ok");
  });

  it("dönüş vermemiş lead'de zincir hatırlatır, takip istenmez; bu kayıt dönüşse istenir", async () => {
    const lead = await newLead();
    const waiting = { ...base, leadId: lead.id, outcome: "awaiting_reply" as const };
    expect(code(await sp.logContact.execute(waiting))).toBe("ok");
    expect(code(await sp.logContact.execute({ ...waiting, outcome: "follow_up", customerReplied: true }))).toBe(
      "contact.next_required",
    );
  });

  it("dönüş vermiş lead'de cevapsız temas da takip ister", async () => {
    const lead = await newLead();
    unwrap(
      await sp.logContact.execute({
        ...base,
        leadId: lead.id,
        next: { type: "call", dueAt: new Date("2026-03-04T07:00:00Z") },
      }),
    );
    const open = h.uow.state.activities.find((a) => a.leadId === lead.id && a.doneAt === null);
    const r = await sp.logContact.execute({
      ...base,
      leadId: lead.id,
      outcome: "awaiting_reply",
      activityId: open?.id ?? null,
    });
    expect(code(r)).toBe("contact.next_required");
  });

  it("yönetici ve hızlı kayıt muaf; kural kapalıyken eski davranış", async () => {
    const lead = await newLead();
    expect(code(await sp.logContact.execute({ ...base, actor: ADMIN, leadId: lead.id }))).toBe("ok");
    const other = await newLead();
    const q = await sp.logContact.execute({
      leadId: other.id,
      actor: REP,
      type: "call",
      outcome: "reply_received",
      quick: true,
    });
    expect(code(q)).toBe("ok");
    const off = createSalesPipeline(h);
    const third = unwrap(
      await off.createLead.execute({ source: "manual", fullName: "Kapalı", email: "k@example.com", actor: REP }),
    ).lead;
    expect(code(await off.logContact.execute({ ...base, leadId: third.id }))).toBe("ok");
  });
});
