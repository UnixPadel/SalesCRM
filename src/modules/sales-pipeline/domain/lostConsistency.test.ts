import { describe, expect, it } from "vitest";
import type { ContactAggregateRow } from "./contact";
import type { Lead, StageEvent } from "./lead";
import { AD_SOURCES, EMPTY_CAMPAIGN, LEAD_SOURCES, emptyTrackingFields } from "./lead";
import { isLegacyImport } from "./leadOrigin";
import { isFormLead } from "./formLead";
import { buildLostCheckReport, checkLostRecord, type LostFacts } from "./lostConsistency";
import type { StageCode } from "./stage";

const lead = (id: string, over: Partial<Lead> = {}): Lead => ({
  id,
  source: "meta_form",
  platformLeadId: null,
  formId: null,
  personId: "p",
  fullName: id,
  email: null,
  phoneE164: null,
  country: "TR",
  city: "",
  company: "",
  productInterest: "",
  campaign: EMPTY_CAMPAIGN,
  assignedUserId: "rep-1",
  currentStage: "LOST",
  isTest: false,
  notes: "",
  extraAnswers: {},
  courtCount: null,
  courtModel: "",
  expectedCloseDate: null,
  organizationId: null,
  ...emptyTrackingFields(),
  createdAt: new Date("2026-11-01T08:00:00Z"),
  updatedAt: new Date("2026-11-01T08:00:00Z"),
  ...over,
});

let seq = 0;
const ev = (leadId: string, stage: StageCode, at: string, over: Partial<StageEvent> = {}): StageEvent => ({
  id: `e${++seq}`,
  leadId,
  changeId: `c${seq}`,
  stageCode: stage,
  occurredAt: new Date(at),
  sequence: seq,
  actorUserId: "rep-1",
  origin: "manual",
  value: null,
  lostReasonCode: null,
  qualificationAnswers: null,
  undoneAt: null,
  ...over,
});
const lostEv = (leadId: string, code: string, at = "2026-11-20T10:00:00Z", over: Partial<StageEvent> = {}) =>
  ev(leadId, "LOST", at, { lostReasonCode: code, lostNote: "not", ...over });

const contact = (leadId: string, over: Partial<ContactAggregateRow> = {}): ContactAggregateRow => ({
  leadId,
  type: "call",
  outcome: "awaiting_reply",
  customerReplied: false,
  estimated: false,
  n: 1,
  firstAt: new Date("2026-11-02T08:00:00Z"),
  lastAt: new Date("2026-11-02T08:00:00Z"),
  ...over,
});

const facts = (over: Partial<LostFacts>): LostFacts => ({
  reasonCode: "competitor",
  contactCount: 1,
  replied: false,
  reachedProposal: false,
  reachedQualified: false,
  ...over,
});

describe("checkLostRecord (A4 kuralları)", () => {
  it("no_contact: Niteliksiz dışındaki her neden temas ister", () => {
    expect(checkLostRecord(facts({ reasonCode: "no_response", contactCount: 0 }))).toEqual(["no_contact"]);
    expect(checkLostRecord(facts({ reasonCode: "postponed", contactCount: 0 }))).toEqual(["no_contact"]);
    expect(checkLostRecord(facts({ reasonCode: "unqualified", contactCount: 0 }))).toEqual([]);
    expect(checkLostRecord(facts({ reasonCode: "no_response", contactCount: 2 }))).toEqual([]);
  });

  it("price_without_proposal: Fiyat yüksek için teklif aşaması gerekir", () => {
    expect(checkLostRecord(facts({ reasonCode: "price_too_high" }))).toEqual(["price_without_proposal"]);
    expect(checkLostRecord(facts({ reasonCode: "price_too_high", reachedProposal: true }))).toEqual([]);
    expect(checkLostRecord(facts({ reasonCode: "price_too_high", contactCount: 0 }))).toEqual([
      "no_contact",
      "price_without_proposal",
    ]);
  });

  it("unqualified_after_qualified: Nitelikli'ye geçmiş lead Niteliksiz olmaz", () => {
    expect(checkLostRecord(facts({ reasonCode: "unqualified", reachedQualified: true }))).toEqual([
      "unqualified_after_qualified",
    ]);
    expect(checkLostRecord(facts({ reasonCode: "unqualified" }))).toEqual([]);
  });

  it("no_response_but_replied: yanıt alınmışken Yanıt vermiyor", () => {
    expect(checkLostRecord(facts({ reasonCode: "no_response", replied: true }))).toEqual(["no_response_but_replied"]);
    expect(checkLostRecord(facts({ reasonCode: "competitor", replied: true }))).toEqual([]);
  });
});

describe("buildLostCheckReport", () => {
  it("son geçerli LOST olayı; yanıt kanıtı, teklif ve nitelikli aşaması olaylardan ve temaslardan", () => {
    const leads = [
      lead("noContact"),
      lead("priceOk"),
      lead("price"),
      lead("replied"),
      lead("qualified"),
      lead("clean"),
      lead("open", { currentStage: "PROPOSAL" }),
    ];
    const events = [
      lostEv("noContact", "no_response", "2026-11-21T10:00:00Z"),
      ev("priceOk", "PROPOSAL", "2026-11-10T10:00:00Z", { value: { amount: 1, currency: "EUR" } }),
      lostEv("priceOk", "price_too_high"),
      lostEv("price", "price_too_high", "2026-11-22T10:00:00Z"),
      lostEv("replied", "no_response"),
      ev("qualified", "QUALIFIED", "2026-11-05T10:00:00Z"),
      lostEv("qualified", "unqualified"),
      lostEv("clean", "competitor"),
    ];
    const contacts = [
      contact("priceOk"),
      contact("price"),
      contact("replied", { outcome: "reply_received" }),
      contact("qualified"),
      contact("clean"),
    ];
    const r = buildLostCheckReport({ leads, events, contacts });
    expect(r.lostTotal).toBe(6);
    expect(r.flaggedTotal).toBe(4);
    expect(r.rows.map((x) => [x.leadId, x.rules])).toEqual([
      ["price", ["price_without_proposal"]],
      ["noContact", ["no_contact"]],
      ["qualified", ["unqualified_after_qualified"]],
      ["replied", ["no_response_but_replied"]],
    ]);
    expect(r.counts).toEqual({
      no_contact: 1,
      price_without_proposal: 1,
      unqualified_after_qualified: 1,
      no_response_but_replied: 1,
    });
    expect(r.rows[0]).toMatchObject({ userId: "rep-1", note: "not", reasonCode: "price_too_high" });
  });

  it("geri alınan olaylar sayılmaz; cevap işareti de yanıt kanıtıdır", () => {
    const leads = [lead("a"), lead("b")];
    const events = [
      ev("a", "PROPOSAL", "2026-11-10T10:00:00Z", { undoneAt: new Date("2026-11-10T10:05:00Z") }),
      lostEv("a", "price_too_high"),
      lostEv("b", "no_response"),
    ];
    const contacts = [contact("a"), contact("b", { outcome: "follow_up", customerReplied: true })];
    const r = buildLostCheckReport({ leads, events, contacts });
    expect(r.rows.map((x) => [x.leadId, x.rules])).toEqual([
      ["a", ["price_without_proposal"]],
      ["b", ["no_response_but_replied"]],
    ]);
  });

  it("dönem ve kullanıcı süzgeci kayıp anına bakar; eski aktarım ve test lead'leri dışarıda", () => {
    const leads = [
      lead("early"),
      lead("inside"),
      lead("other", { assignedUserId: "rep-2" }),
      lead("excel", { source: "import", platformLeadId: "excel:satis:12" }),
      lead("test", { isTest: true }),
    ];
    const events = [
      lostEv("early", "no_response", "2026-10-31T10:00:00Z"),
      lostEv("inside", "no_response", "2026-11-15T10:00:00Z"),
      lostEv("other", "no_response", "2026-11-15T10:00:00Z", { actorUserId: "rep-2" }),
      lostEv("excel", "no_response", "2026-11-15T10:00:00Z", { actorUserId: "import" }),
      lostEv("test", "no_response", "2026-11-15T10:00:00Z"),
    ];
    const from = new Date("2026-11-01T00:00:00Z");
    const to = new Date("2026-12-01T00:00:00Z");
    const r = buildLostCheckReport({ leads, events, contacts: [], from, to });
    expect(r.rows.map((x) => x.leadId).sort()).toEqual(["inside", "other"]);
    const mine = buildLostCheckReport({ leads, events, contacts: [], from, to, userId: "rep-1" });
    expect(mine.rows.map((x) => x.leadId)).toEqual(["inside"]);
    expect(mine.lostTotal).toBe(1);
  });
});

describe("isLegacyImport", () => {
  const l = (over: Partial<Lead>) => lead("x", over);
  it("Excel/MySQL/eski JSON aktarımı ve eski web kayıtları eski; form tablosu ve canlı kaynaklar değil", () => {
    expect(isLegacyImport(l({ source: "import", platformLeadId: "excel:satis:3" }))).toBe(true);
    expect(isLegacyImport(l({ source: "import", platformLeadId: "mysql:musteri:9" }))).toBe(true);
    expect(isLegacyImport(l({ source: "import", platformLeadId: null }))).toBe(true);
    expect(isLegacyImport(l({ source: "web_form", extraAnswers: { import_source: "wp-legacy" } }))).toBe(true);
    expect(isLegacyImport(l({ source: "import", platformLeadId: "sheet:abc" }))).toBe(false);
    expect(isLegacyImport(l({ source: "meta_form", extraAnswers: { excel_no: 5 } }))).toBe(false);
    expect(isLegacyImport(l({ source: "manual" }))).toBe(false);
  });
});

describe("isFormLead", () => {
  const f = (source: string, platformLeadId: string | null = null, extraAnswers: Record<string, unknown> = {}) =>
    isFormLead({ source, platformLeadId, extraAnswers });
  it("reklam ve site formu, form tablosu ve platformla eşleşmiş aktarım form lead'idir; elle açılan ve Excel değil", () => {
    expect(f("meta_form")).toBe(true);
    expect(f("google_form")).toBe(true);
    expect(f("web_form")).toBe(true);
    expect(f("import", "sheet:abc")).toBe(true);
    expect(f("import", "excel:satis:3", { platform_source: "meta_form" })).toBe(true);
    expect(f("import", "excel:satis:3")).toBe(false);
    expect(f("import", null, { platform_source: "manual" })).toBe(false);
    expect(f("manual")).toBe(false);
    expect(f("manual", null, { platform_source: "web_form" })).toBe(false);
  });

  it("kaynak kümesi AD_SOURCES ile aynı (formLead.ts bağımlılıksız, kümeyi kendisi tutar)", () => {
    for (const s of LEAD_SOURCES) expect(f(s), s).toBe((AD_SOURCES as readonly string[]).includes(s));
  });
});
