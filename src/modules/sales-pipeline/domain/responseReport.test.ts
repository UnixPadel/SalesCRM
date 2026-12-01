import { describe, expect, it } from "vitest";
import type { Lead } from "./lead";
import { EMPTY_CAMPAIGN, emptyTrackingFields } from "./lead";
import { buildResponseReport, type FirstContactRow } from "./responseReport";

const NOW = new Date("2026-12-01T12:00:00Z");
const H = 3_600_000;

const lead = (id: string, createdAt: string, over: Partial<Lead> = {}): Lead => ({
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
  currentStage: "NEW",
  isTest: false,
  notes: "",
  extraAnswers: {},
  courtCount: null,
  courtModel: "",
  expectedCloseDate: null,
  organizationId: null,
  ...emptyTrackingFields(),
  createdAt: new Date(createdAt),
  updatedAt: new Date(createdAt),
  ...over,
});
const after = (l: Lead, hours: number): FirstContactRow => ({
  leadId: l.id,
  recordedAt: new Date(l.createdAt.getTime() + hours * H),
});

describe("buildResponseReport (A5)", () => {
  it("ortalama, ortanca, 24 saat oranı ve bekleyenler", () => {
    const a = lead("a", "2026-11-20T09:00:00Z");
    const b = lead("b", "2026-11-20T09:00:00Z");
    const c = lead("c", "2026-11-20T09:00:00Z");
    const d = lead("d", "2026-11-20T09:00:00Z"); // hiç dönülmedi, 24 saati çoktan doldu
    const fresh = lead("fresh", "2026-12-01T06:00:00Z"); // 6 saatlik, henüz dönülmedi: orana girmez
    const r = buildResponseReport({
      leads: [a, b, c, d, fresh],
      firstContacts: [after(a, 1), after(b, 3), after(c, 50)],
      now: NOW,
      teamIds: ["rep-1"],
    });
    expect(r.rows).toEqual([
      {
        ownerId: "rep-1",
        leads: 5,
        responded: 3,
        waiting: 2,
        avgHours: 18,
        medianHours: 3,
        within24: 2,
        eligible24: 4,
        rate24: 0.5,
      },
    ]);
    expect(r.total).toMatchObject({ leads: 5, responded: 3, rate24: 0.5 });
  });

  it("çift sayıda değerde ortanca ortadaki ikinin ortalaması; aynı lead'in en erken teması alınır; eksi süre 0", () => {
    const a = lead("a", "2026-11-20T09:00:00Z");
    const b = lead("b", "2026-11-20T09:00:00Z");
    const r = buildResponseReport({
      leads: [a, b],
      firstContacts: [after(a, 5), after(a, 2), after(b, -1)],
      now: NOW,
      teamIds: null,
    });
    expect(r.rows[0]).toMatchObject({ avgHours: 1, medianHours: 1, within24: 2, rate24: 1 });
  });

  it("satır sırası: ekip, ekip dışı sahipler, havuz; ekipten lead'i olmayan da sıfırla görünür", () => {
    const r = buildResponseReport({
      leads: [
        lead("p", "2026-11-20T09:00:00Z", { assignedUserId: null }),
        lead("x", "2026-11-20T09:00:00Z", { assignedUserId: "zz-old" }),
        lead("y", "2026-11-20T09:00:00Z", { assignedUserId: "rep-2" }),
        lead("t", "2026-11-20T09:00:00Z", { isTest: true }),
      ],
      firstContacts: [],
      now: NOW,
      teamIds: ["rep-1", "rep-2"],
    });
    expect(r.rows.map((x) => [x.ownerId, x.leads])).toEqual([
      ["rep-1", 0],
      ["rep-2", 1],
      ["zz-old", 1],
      [null, 1],
    ]);
    expect(r.rows[0]).toMatchObject({ avgHours: null, medianHours: null, rate24: null });
    expect(r.total.leads).toBe(3);
  });
});
