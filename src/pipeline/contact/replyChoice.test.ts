import { describe, expect, it } from "vitest";
import type { ContactDefaultsDto, ContactFormDto } from "../../modules/sales-pipeline/api/dto.contact";
import { buildBody, effectiveTarget, initialState, saveBlockers, type ContactRules } from "./dialogState";
import { pickOutcome, pickReply, replyChoice } from "./replyChoice";

const RULES: ContactRules = {
  defaultOutcome: {
    call: "awaiting_reply",
    email: "awaiting_reply",
    whatsapp: "awaiting_reply",
    other: "awaiting_reply",
    meeting: "reply_received",
    site_visit: "reply_received",
    proposal_sent: "proposal_sent",
  },
  repliedFlagOutcomes: ["follow_up", "proposal_sent"],
  repliedDefaultTypes: ["call", "meeting", "site_visit"],
  statusOutcomes: ["reply_received", "negative", "agreed", "proposal_sent"],
  statusStages: {
    interested: "QUALIFIED",
    project_phase: "QUALIFIED",
    collecting_prices: "QUALIFIED",
    buyer_ready: "QUALIFIED",
    waiting_proposal: "QUALIFIED",
    not_interested: "LOST",
  },
  statusLostReasons: { not_interested: "not_interested" },
  noNextTargets: ["WON", "LOST"],
  noteMax: 4000,
  minContactDate: "2024-01-01",
  futureToleranceMinutes: 5,
  requireNextStep: false,
  replyOutcomes: ["reply_received", "negative", "agreed"],
};

// Sunucunun 2026-12-16 kuralı: Dönüş alındı → Üzerinde çalışılıyor (sabit).
const row = (stage: ContactDefaultsDto["stage"]) => ({ next: null, stage });
const outcomes = {
  awaiting_reply: row({ target: "CONTACTED", mode: "fixed" }),
  reply_received: row({ target: "QUALIFIED", mode: "fixed" }),
  follow_up: row({ target: "CONTACTED", mode: "fixed" }),
  proposal_sent: row({ target: "PROPOSAL", mode: "fixed" }),
  negative: row({ target: "LOST", mode: "fixed" }),
  agreed: row({ target: "WON", mode: "unchecked" }),
};

const form = (customerStatus: string | null = null): ContactFormDto => ({
  lead: {
    id: "l1",
    fullName: "Test",
    currentStage: "NEW",
    assignedUserId: "u1",
    customerStatus,
    createdAt: "2026-11-01T09:00:00Z",
    replyChain: true,
  },
  openActivities: [],
  completableId: null,
  completableByType: {},
  channels: ["call", "whatsapp", "email", "meeting", "other"],
  defaultType: "call",
  defaults: { call: outcomes, whatsapp: outcomes },
  canSetStatus: true,
  assignsOnSave: false,
  stageOptions: ["CONTACTED", "QUALIFIED", "PROPOSAL", "WON", "LOST"],
  now: "2026-11-10T10:00:00Z",
  timeZone: "Europe/Istanbul",
});

describe("Dönüş alındı · İlgili / İlgisiz", () => {
  it("başka sonuçta seçenek yok; Dönüş alındı varsayılan olarak İlgili sayılır", () => {
    const f = form();
    const s = initialState(f, RULES, { type: "call" });
    expect(replyChoice(s, f)).toBeNull();
    expect(replyChoice({ ...s, outcome: "reply_received" }, f)).toBe("interested");
  });

  it("İlgili: durum İlgili olur, lead Üzerinde çalışılıyor'a geçer", () => {
    const f = form();
    const s = pickReply(initialState(f, RULES, { type: "call" }), "interested", f, RULES);
    expect(s).toMatchObject({ outcome: "reply_received", status: "interested", lostReason: "" });
    expect(replyChoice(s, f)).toBe("interested");
    expect(effectiveTarget(s, f, RULES)).toBe("QUALIFIED");
    expect(buildBody(s, f, RULES)).toMatchObject({ outcome: "reply_received", customerStatus: "interested" });
  });

  it("Teklif bekliyor: durum yazılır, lead Üzerinde çalışılıyor'a geçer, orada olan yerinde kalır", () => {
    const f = form("buyer_ready");
    const s = pickReply(initialState(f, RULES, { type: "call" }), "waiting_proposal", f, RULES);
    expect(replyChoice(s, f)).toBe("waiting_proposal");
    expect(effectiveTarget(s, f, RULES)).toBe("QUALIFIED");
    expect(buildBody(s, f, RULES)).toMatchObject({ outcome: "reply_received", customerStatus: "waiting_proposal" });
    // İlgili'ye dönünce "Teklif bekliyor" kalmaz, lead'in kendi olumlu durumu gelir.
    expect(pickReply(s, "interested", f, RULES).status).toBe("buyer_ready");
    const working = form("waiting_proposal");
    working.lead.currentStage = "QUALIFIED";
    working.stageOptions = ["PROPOSAL", "WON", "LOST"];
    working.defaults = { call: { ...outcomes, reply_received: row(null) } };
    const again = pickReply(initialState(working, RULES, { type: "call" }), "waiting_proposal", working, RULES);
    expect(effectiveTarget(again, working, RULES)).toBeNull();
    expect(pickReply(again, "interested", working, RULES).status).toBe("interested");
  });

  it("İlgisiz: durum İlgisiz olur, lead Kaybedildi olur; neden önseçili, not zorunlu", () => {
    const f = form();
    const s = pickReply(initialState(f, RULES, { type: "call" }), "not_interested", f, RULES);
    expect(s).toMatchObject({ outcome: "reply_received", status: "not_interested", lostReason: "not_interested" });
    expect(replyChoice(s, f)).toBe("not_interested");
    expect(effectiveTarget(s, f, RULES)).toBe("LOST");
    expect(saveBlockers(s, f, RULES, Date.parse(f.now), 1)).toContain("contact.needLostNote");
    expect(buildBody({ ...s, lostNote: "Bütçe yok" }, f, RULES)).toMatchObject({
      customerStatus: "not_interested",
      stage: { target: "LOST", lostReasonCode: "not_interested", lostNote: "Bütçe yok" },
    });
  });

  it("İlgisiz'den İlgili'ye dönünce önseçili neden kalkar, lead'in olumlu durumu korunur", () => {
    const f = form("buyer_ready");
    const start = initialState(f, RULES, { type: "call" });
    const lost = pickReply(start, "not_interested", f, RULES);
    const back = pickReply(lost, "interested", f, RULES);
    expect(back).toMatchObject({ status: "buyer_ready", lostReason: "" });
    expect(replyChoice(back, f)).toBe("interested");
    expect(effectiveTarget(back, f, RULES)).toBe("QUALIFIED");
  });

  it("başka sonuca geçince seçeneğin yazdığı durum ve önseçili neden geri alınır", () => {
    const f = form("project_phase");
    const start = initialState(f, RULES, { type: "call" });
    // İlgili → Olumsuz: durum lead'in kendi durumuna döner (undefined = dokunma), "İlgili" kaydedilmez.
    const negative = pickOutcome(pickReply(start, "interested", f, RULES), "negative", f, RULES);
    expect(negative).toMatchObject({ outcome: "negative", status: undefined, lostReason: "" });
    expect(buildBody({ ...negative, lostReason: "competitor", lostNote: "Rakip" }, f, RULES)).not.toHaveProperty(
      "customerStatus",
    );
    // İlgisiz → Dönüş bekleniyor: lead Kaybedildi'ye gitmez, önseçili neden silinir.
    const waiting = pickOutcome(pickReply(start, "not_interested", f, RULES), "awaiting_reply", f, RULES);
    expect(waiting).toMatchObject({ outcome: "awaiting_reply", status: undefined, lostReason: "" });
    expect(effectiveTarget(waiting, f, RULES)).toBe("CONTACTED");
    // Dönüş alındı dışındaki sonuçlar arasında geçişte elle seçilen durum kalır.
    const manual = pickOutcome({ ...start, outcome: "negative", status: "buyer_ready" }, "agreed", f, RULES);
    expect(manual.status).toBe("buyer_ready");
  });
});
