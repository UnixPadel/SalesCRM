import { describe, expect, it } from "vitest";
import type { Lead, StageEvent } from "./lead";
import { EMPTY_CAMPAIGN, emptyTrackingFields } from "./lead";
import { buildTeamReport, deviationOf, type TeamReportInput } from "./teamReport";

// 2026-12-01 Salı; hafta 2026-W49 = 30 Kasım Pazartesi 00:00 İstanbul (29 Kasım 21:00 UTC) ile başlar.
const NOW = new Date("2026-12-01T12:00:00Z");
const FROM = new Date("2026-11-01T00:00:00+03:00");
const TO = new Date("2026-12-01T00:00:00+03:00");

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

const won = (leadId: string, at: string, amount: number | null, over: Partial<StageEvent> = {}): StageEvent => ({
  id: `e-${leadId}`,
  leadId,
  changeId: `c-${leadId}`,
  stageCode: "WON",
  occurredAt: new Date(at),
  sequence: 2,
  actorUserId: "rep-1",
  origin: "manual",
  value: amount === null ? null : { amount, currency: "EUR" },
  lostReasonCode: null,
  qualificationAnswers: null,
  undoneAt: null,
  ...over,
});

const build = (over: Partial<TeamReportInput>) =>
  buildTeamReport({
    leads: [],
    events: [],
    neverReachedIds: new Set(),
    openActivities: [],
    weekContacts: [],
    teamIds: ["rep-1", "rep-2", "rep-3"],
    from: FROM,
    to: TO,
    now: NOW,
    ...over,
  });

describe("buildTeamReport", () => {
  it("dağılım: dönemde gelen lead şu anki sahibe yazılır; ortalama havuzu ve lead taşımayan kişiyi saymaz", () => {
    const leads = [
      ...Array.from({ length: 6 }, (_, k) => lead(`a${k}`, "2026-11-10T09:00:00Z", { assignedUserId: "rep-1" })),
      ...Array.from({ length: 2 }, (_, k) => lead(`b${k}`, "2026-11-12T09:00:00Z", { assignedUserId: "rep-2" })),
      lead("p1", "2026-11-15T09:00:00Z", { assignedUserId: null }),
      lead("old", "2026-09-01T09:00:00Z", { assignedUserId: "rep-2" }), // dönem dışı: yalnız açık yüke girer
      lead("t", "2026-11-15T09:00:00Z", { isTest: true }),
    ];
    const r = build({ leads });
    expect(r.kpis).toMatchObject({ received: 9, assigned: 8, repCount: 2, poolOpen: 1 });
    expect(r.kpis.receivedPerRep).toEqual({ avg: 4, min: 2, max: 6 });
    expect(r.kpis.openPerRep).toEqual({ avg: 4.5, min: 3, max: 6 });
    // rep-3'ün hiçbir sayısı yok: satır almaz, ortalamayı da düşürmez.
    expect(r.rows.map((x) => [x.ownerId, x.received, x.open, x.receivedDev])).toEqual([
      ["rep-1", 6, 6, 0.5],
      ["rep-2", 2, 3, -0.5],
    ]);
    expect(r.pool).toMatchObject({ received: 1, open: 1 });
    expect(r.total).toMatchObject({ received: 9, open: 10 });
  });

  it("ekip dışı sahip satır alır ama ortalamaya girmez; dizin bilinmiyorsa lead'i olan herkes sayılır", () => {
    const leads = [
      lead("a", "2026-11-10T09:00:00Z", { assignedUserId: "rep-1" }),
      lead("x", "2026-11-10T09:00:00Z", { assignedUserId: "zz-old" }),
      lead("y", "2026-11-11T09:00:00Z", { assignedUserId: "zz-old" }),
      lead("z", "2026-11-12T09:00:00Z", { assignedUserId: "zz-old" }),
    ];
    const withTeam = build({ leads });
    expect(withTeam.kpis.repCount).toBe(1);
    expect(withTeam.rows.map((x) => [x.ownerId, x.counted, x.receivedDev])).toEqual([
      ["rep-1", true, 0],
      ["zz-old", false, null],
    ]);
    const noDirectory = build({ leads, teamIds: null });
    expect(noDirectory.kpis.repCount).toBe(2);
    expect(noDirectory.kpis.receivedPerRep).toEqual({ avg: 2, min: 1, max: 3 });
  });

  it("karne: açık lead'de hiç ulaşılmamış, gecikmiş iş, bu haftaki temas ve dönemde kazanılan", () => {
    const leads = [
      lead("a", "2026-11-10T09:00:00Z"),
      lead("b", "2026-11-10T09:00:00Z"),
      lead("lost", "2026-11-10T09:00:00Z", { currentStage: "LOST" }),
      lead("w1", "2026-10-01T09:00:00Z", { currentStage: "WON" }),
      lead("w2", "2026-10-01T09:00:00Z", { currentStage: "WON" }),
      lead("w3", "2026-10-01T09:00:00Z", { currentStage: "WON" }),
    ];
    const r = build({
      leads,
      neverReachedIds: new Set(["a", "lost"]), // kapanmış lead sayılmaz
      openActivities: [
        { leadId: "a", dueAt: new Date("2026-11-30T09:00:00Z") },
        { leadId: "a", dueAt: new Date("2026-11-29T09:00:00Z") }, // aynı lead'de ikinci gecikmiş iş: bir kez sayılır
        { leadId: "b", dueAt: new Date("2026-12-05T09:00:00Z") }, // vadesi gelmedi
        { leadId: "yok", dueAt: new Date("2026-11-01T09:00:00Z") }, // kapsam dışı lead
      ],
      weekContacts: [
        { userId: "rep-1", n: 7 },
        { userId: "boss", n: 2 },
      ],
      events: [
        won("w1", "2026-11-20T10:00:00Z", 1000),
        won("w2", "2026-12-01T08:00:00Z", 5000), // dönemin dışında (Aralık)
        won("w3", "2026-11-25T10:00:00Z", 400, { undoneAt: new Date("2026-11-26T10:00:00Z") }),
      ],
    });
    expect(r.rows[0]).toMatchObject({
      ownerId: "rep-1",
      open: 2,
      neverReached: 1,
      overdue: 1,
      weekContacts: 7,
      won: 1,
      wonEur: 1000,
    });
    // Lead'i olmayan ama temas giren kullanıcı satır alır, ortalamaya girmez.
    expect(r.rows[1]).toMatchObject({ ownerId: "boss", weekContacts: 2, counted: false });
    expect(r.total.weekContacts).toBe(9);
    expect(r.kpis.repCount).toBe(1);
  });

  it("havuz: en eski açık lead'in gün sayısı; havuz boşsa null", () => {
    const r = build({
      leads: [
        lead("p1", "2026-11-22T12:00:00Z", { assignedUserId: null }),
        lead("p2", "2026-11-29T12:00:00Z", { assignedUserId: null }),
        lead("p-lost", "2026-01-01T12:00:00Z", { assignedUserId: null, currentStage: "LOST" }),
      ],
    });
    expect(r.kpis).toMatchObject({ poolOpen: 2, poolOldestDays: 9 });
    expect(build({}).kpis).toMatchObject({ poolOpen: 0, poolOldestDays: null, repCount: 0 });
    expect(build({}).kpis.receivedPerRep).toEqual({ avg: null, min: null, max: null });
  });

  it("haftalık lead akışı: Pazartesi 00:00 İstanbul sınırı, eskiden yeniye, son hafta 'sürüyor'", () => {
    const r = build({
      flowWeeks: 3,
      leads: [
        lead("sun", "2026-11-29T20:59:00Z"), // Pazar 23:59 İstanbul: W48
        lead("mon", "2026-11-29T21:00:00Z", { source: "web_form" }), // Pazartesi 00:00 İstanbul: W49
        lead("w47", "2026-11-18T09:00:00Z"),
        lead("eski", "2026-10-01T09:00:00Z"), // pencere dışı
      ],
    });
    expect(r.week.key).toBe("2026-W49");
    expect(r.leadFlow.map((w) => [w.week, w.count, w.current])).toEqual([
      ["2026-W47", 1, false],
      ["2026-W48", 1, false],
      ["2026-W49", 1, true],
    ]);
    expect(r.leadFlow[2]!.bySource).toEqual({ web_form: 1 });
  });

  describe("gelen lead (intake)", () => {
    // NOW = 1 Aralık 15:00 İstanbul. 7 gün: 25 Kasım 00:00'dan; 30 gün: 2 Kasım 00:00'dan; bugün dahil.
    const leads = [
      lead("now", "2026-12-01T12:00:00.000Z"),
      lead("h24", "2026-11-30T12:00:00.000Z"), // tam 24 saat önce: içeride
      lead("h24-dis", "2026-11-30T11:59:59.999Z"),
      lead("d7", "2026-11-24T21:00:00Z", { assignedUserId: "rep-2" }), // 25 Kasım 00:00 İstanbul
      lead("d7-dis", "2026-11-24T20:59:00Z", { assignedUserId: "rep-2" }),
      lead("d30", "2026-11-01T21:00:00Z", { assignedUserId: null }), // 2 Kasım 00:00 İstanbul
      lead("d30-dis", "2026-11-01T20:59:00Z", { assignedUserId: "rep-3" }), // yalnız açık lead
      lead("ice", "2026-11-28T09:00:00Z", { source: "import", assignedUserId: "zz-old", currentStage: "LOST" }),
      lead("test", "2026-12-01T09:00:00Z", { isTest: true }),
    ];

    it("sınırlar, toplu aktarım sayılır, test lead'i sayılmaz; açık lead'i olan 0 ile satır alır", () => {
      const { intake } = build({ leads });
      expect(intake.windows).toEqual({
        h24: { from: "2026-11-30T12:00:00.000Z", to: "2026-12-01T12:00:00.000Z" },
        d7: { from: "2026-11-25", to: "2026-12-01" },
        d30: { from: "2026-11-02", to: "2026-12-01" },
      });
      expect(intake.rows.map((r) => [r.ownerId, r.h24, r.d7, r.d30])).toEqual([
        ["rep-1", 2, 3, 3],
        ["rep-2", 0, 1, 2],
        ["rep-3", 0, 0, 0],
        ["zz-old", 0, 1, 1],
      ]);
      expect(intake.pool).toMatchObject({ h24: 0, d7: 0, d30: 1 });
      expect(intake.total).toMatchObject({ h24: 2, d7: 5, d30: 7 });
      expect(intake.rows[0]!.perDay).toBeCloseTo(0.1);
      expect(intake.total.perDay).toBeCloseTo(7 / 30);
    });

    it("satırlar + havuz = toplam; dönem süzgeci değiştirmez; aynı 30 günde 'dönemde gelen' ile tutar", () => {
      const { intake } = build({ leads });
      for (const k of ["h24", "d7", "d30"] as const)
        expect(intake.rows.reduce((s, r) => s + r[k], 0) + intake.pool[k]).toBe(intake.total[k]);
      const other = { from: new Date("2020-01-01T00:00:00Z"), to: new Date("2020-02-01T00:00:00Z") };
      expect(build({ leads, ...other }).intake).toEqual(intake);
      const last30 = { from: new Date("2026-11-02T00:00:00+03:00"), to: new Date("2026-12-02T00:00:00+03:00") };
      expect(build({ leads, ...last30 }).kpis.received).toBe(intake.total.d30);
    });

    it("gün sınırı verilen saat diliminde", () => {
      const { windows } = build({ now: new Date("2026-12-01T22:30:00Z") }).intake;
      expect(windows.d7).toEqual({ from: "2026-11-26", to: "2026-12-02" }); // İstanbul'da 2 Aralık 01:30
      const utc = build({ now: new Date("2026-12-01T22:30:00Z"), timeZone: "UTC" }).intake;
      expect(utc.windows.d7).toEqual({ from: "2026-11-25", to: "2026-12-01" });
    });
  });

  it("deviationOf: ortalama yoksa ya da 0 ise null", () => {
    expect(deviationOf(15, 12)).toBe(0.25);
    expect(deviationOf(3, 0)).toBeNull();
    expect(deviationOf(3, null)).toBeNull();
  });
});
