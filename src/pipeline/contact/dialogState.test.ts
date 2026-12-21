import { describe, expect, it } from "vitest";
import type { ContactDefaultsDto, ContactFormDto } from "../../modules/sales-pipeline/api/dto.contact";
import {
  needsNext,
  buildBody,
  changeChannel,
  effectiveTarget,
  evidenceRule,
  initialState,
  nextBlocked,
  pickPlan,
  retarget,
  saveBlockers,
  setStatus,
  showsStatus,
  stageChoice,
  statusStage,
  type ContactRules,
} from "./dialogState";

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

const next = { type: "call" as const, dueAt: "2026-11-13T06:00:00.000Z", subject: "Takip araması" };
const row = (stage: ContactDefaultsDto["stage"], withNext = true) => ({
  next: withNext ? next : null,
  stage,
});
// Sunucunun Yeni lead için gönderdiği satırlar (2026-12-16).
const outcomes = (type: "call" | "whatsapp") => ({
  awaiting_reply: row({ target: "CONTACTED", mode: "fixed" }),
  reply_received: row({ target: "QUALIFIED", mode: "fixed" }),
  follow_up: row({ target: "CONTACTED", mode: "fixed" }),
  proposal_sent: row({ target: "PROPOSAL", mode: "fixed" }, false),
  negative: row({ target: "LOST", mode: "fixed" }, false),
  agreed: row({ target: "WON", mode: "unchecked" }, false),
  ...(type ? {} : {}),
});

const pick = (s: ReturnType<typeof initialState>, f: ContactFormDto) => {
  const c = stageChoice(s, f, RULES);
  return { selected: c.selected, open: c.options.filter((o) => !o.disabled).map((o) => o.code), locked: c.locked };
};

const FORM: ContactFormDto = {
  lead: {
    id: "l1",
    fullName: "Test",
    currentStage: "NEW",
    assignedUserId: null,
    customerStatus: null,
    createdAt: "2026-11-01T09:00:00Z",
    replyChain: true,
  },
  openActivities: [{ id: "a1", type: "whatsapp", subject: "WhatsApp takibi", dueAt: "2026-11-10T06:00:00Z" }],
  completableId: "a1",
  completableByType: { call: "a1", whatsapp: "a1", email: "a1", meeting: "a1", other: "a1" },
  channels: ["call", "whatsapp", "email", "meeting", "other"],
  defaultType: "whatsapp",
  defaults: { call: outcomes("call"), whatsapp: outcomes("whatsapp") },
  canSetStatus: true,
  assignsOnSave: true,
  stageOptions: ["CONTACTED", "QUALIFIED", "PROPOSAL", "WON", "LOST"],
  now: "2026-11-10T10:00:00Z",
  timeZone: "Europe/Istanbul",
};

describe("dialogState", () => {
  it("başlangıç: tamamlanacak plan ve kanalı; kanalın varsayılan sonucu; takip açık", () => {
    const s = initialState(FORM, RULES);
    expect(s).toMatchObject({ activityId: "a1", type: "whatsapp", outcome: "awaiting_reply", planNext: true });
    // Yeni lead her temasla en az İletişim kuruldu olur.
    expect(effectiveTarget(s, FORM, RULES)).toBe("CONTACTED");
  });

  describe("Aşama satırı: panodaki sütunlar (2026-12-21)", () => {
    const CONTACTED: ContactFormDto = {
      ...FORM,
      lead: { ...FORM.lead, currentStage: "CONTACTED" },
      stageOptions: ["QUALIFIED", "PROPOSAL", "WON", "LOST"],
      defaults: {
        call: {
          ...outcomes("call"),
          awaiting_reply: row(null),
          follow_up: row(null),
        },
      },
    };
    const at = Date.parse(FORM.now);

    it("sonuç aşama istemiyorsa lead yerinde kalır; her ileri sütun seçilebilir", () => {
      const s = initialState(CONTACTED, RULES, { type: "call", outcome: "awaiting_reply" });
      expect(pick(s, CONTACTED)).toEqual({
        selected: "CONTACTED",
        open: ["CONTACTED", "QUALIFIED", "PROPOSAL", "WON", "LOST"],
        locked: false,
      });
      expect(effectiveTarget(s, CONTACTED, RULES)).toBeNull();
      expect(buildBody(s, CONTACTED, RULES).stage).toBeUndefined();
    });

    it("Dönüş bekleniyor + Kaybedildi: neden ve not ister, takip kapanır, gövdede Kaybedildi gider", () => {
      const s = {
        ...initialState(CONTACTED, RULES, { type: "call", outcome: "awaiting_reply" }),
        stage: "LOST" as const,
      };
      expect(effectiveTarget(s, CONTACTED, RULES)).toBe("LOST");
      expect(nextBlocked(s, CONTACTED, RULES)).not.toBeNull();
      expect(saveBlockers(s, CONTACTED, RULES, at)).toEqual(["contact.needReason", "contact.needLostNote"]);
      const done = { ...s, lostReason: "competitor", lostNote: "Rakibi seçti" };
      expect(saveBlockers(done, CONTACTED, RULES, at)).toEqual([]);
      const body = buildBody(done, CONTACTED, RULES);
      expect(body.stage).toEqual({ target: "LOST", lostReasonCode: "competitor", lostNote: "Rakibi seçti" });
      expect(body.next).toBeNull();
    });

    it("sonuç önerir: Teklif gönderildi Sıcak lead'i önseçer; gerisi kapalı, ilerisi ve Kaybedildi açık", () => {
      const s = initialState(CONTACTED, RULES, { type: "call", outcome: "proposal_sent" });
      expect(pick(s, CONTACTED)).toEqual({ selected: "PROPOSAL", open: ["PROPOSAL", "WON", "LOST"], locked: false });
      expect(effectiveTarget({ ...s, stage: "WON" }, CONTACTED, RULES)).toBe("WON");
      // Kapalı sütun seçilmiş olsa da önerilene dönülür.
      expect(effectiveTarget({ ...s, stage: "QUALIFIED" }, CONTACTED, RULES)).toBe("PROPOSAL");
    });

    it("seçilen sütun sonuç değişince kalır; yeni sonuçla kapandıysa önerilene döner", () => {
      const s = {
        ...initialState(CONTACTED, RULES, { type: "call", outcome: "awaiting_reply" }),
        stage: "QUALIFIED" as const,
      };
      const reply = retarget({ ...s, outcome: "reply_received" }, CONTACTED, RULES);
      expect(effectiveTarget(reply, CONTACTED, RULES)).toBe("QUALIFIED");
      const proposal = retarget({ ...s, outcome: "proposal_sent" }, CONTACTED, RULES);
      expect(effectiveTarget(proposal, CONTACTED, RULES)).toBe("PROPOSAL");
    });

    it("Olumsuz ve İlgisiz kilittir: yalnız Kaybedildi", () => {
      const neg = initialState(CONTACTED, RULES, { type: "call", outcome: "negative" });
      expect(pick({ ...neg, stage: "WON" }, CONTACTED)).toEqual({ selected: "LOST", open: ["LOST"], locked: true });
      const cold = setStatus(
        initialState(CONTACTED, RULES, { type: "call", outcome: "reply_received" }),
        "not_interested",
        RULES,
      );
      expect(pick({ ...cold, stage: "PROPOSAL" }, CONTACTED)).toEqual({
        selected: "LOST",
        open: ["LOST"],
        locked: true,
      });
    });

    it("Yeni lead yerinde kalamaz: en az İletişim kuruldu; Anlaşma Kazanıldı'yı önseçmez", () => {
      const s = initialState(FORM, RULES, { type: "call", outcome: "agreed" });
      expect(pick(s, FORM)).toEqual({
        selected: "CONTACTED",
        open: ["CONTACTED", "QUALIFIED", "PROPOSAL", "WON", "LOST"],
        locked: false,
      });
    });

    it("kapanmış lead'de sütun yok; aşama gönderilmez", () => {
      const won: ContactFormDto = { ...FORM, lead: { ...FORM.lead, currentStage: "WON" }, stageOptions: [] };
      const s = initialState(won, RULES, { type: "call", outcome: "reply_received" });
      expect(stageChoice(s, won, RULES).options).toHaveLength(1);
      expect(buildBody(s, won, RULES).stage).toBeUndefined();
    });
  });

  it("Teklif gönderildi: aşama sabit; takip elle planlanabilir (otomatik teklif takibi yok), önerilmediği için next yok", () => {
    const s = retarget({ ...initialState(FORM, RULES), outcome: "proposal_sent" }, FORM, RULES);
    expect(stageChoice(s, FORM, RULES).selected).toBe("PROPOSAL");
    expect(nextBlocked(s, FORM, RULES)).toBeNull();
    const body = buildBody(s, FORM, RULES);
    expect(body.stage).toEqual({ target: "PROPOSAL" });
    expect(body.next).toBeNull();
  });

  it("görüşme notu isteğe bağlı: boş ya da yalnız boşluk not kaydı durdurmaz", () => {
    const s = initialState(FORM, RULES);
    const at = Date.parse(FORM.now);
    // Dosya kuralı ayrı test edilir; burada ekli sayılır.
    const answered = s;
    expect(saveBlockers(answered, FORM, RULES, at, 1)).toEqual([]);
    expect(saveBlockers({ ...answered, note: "   " }, FORM, RULES, at, 1)).toEqual([]);
    expect(buildBody({ ...answered, note: "   " }, FORM, RULES).note).toBe("");
    expect(saveBlockers({ ...answered, note: "Fiyat listesi istedi" }, FORM, RULES, at, 1)).toEqual([]);
  });

  it("ekran görüntüsü yalnız ilk iletişimde zorunlu: Yeni lead'den çıkarken dosyasız kayıt durur", () => {
    const at = Date.parse(FORM.now);
    const yes = initialState(FORM, RULES, { type: "whatsapp" });
    expect(buildBody(yes, FORM, RULES).stage).toEqual({ target: "CONTACTED" });
    expect(saveBlockers(yes, FORM, RULES, at, 0)).toEqual(["contact.needFile"]);
    expect(saveBlockers(yes, FORM, RULES, at, 1)).toEqual([]);
    // Sonraki kayıtlar: lead artık İletişim kuruldu'da.
    const later: ContactFormDto = {
      ...FORM,
      lead: { ...FORM.lead, currentStage: "CONTACTED" },
      stageOptions: ["QUALIFIED", "PROPOSAL", "WON", "LOST"],
      defaults: { whatsapp: { ...outcomes("whatsapp"), awaiting_reply: row(null) } },
    };
    expect(saveBlockers(yes, later, RULES, at, 0)).toEqual([]);
  });

  it("dosya kuralı: aşama × hedef × kanal tablosu", () => {
    const stages = ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL", "WON", "LOST"] as const;
    const types = ["call", "whatsapp", "email", "meeting", "site_visit", "other", null] as const;
    for (const from of stages) {
      for (const target of [...stages, null]) {
        for (const type of types) {
          const expected =
            from === "NEW" &&
            (target === "CONTACTED" || target === "QUALIFIED" || target === "PROPOSAL" || target === "WON") &&
            (type === "call" || type === "whatsapp");
          expect([from, target, type, evidenceRule(type, from, target).required]).toEqual([
            from,
            target,
            type,
            expected,
          ]);
        }
      }
    }
  });

  it("dosya ipucu: zorunluysa kanalın, değilse aşamanın ya da kanalın metni", () => {
    expect(evidenceRule("whatsapp", "NEW", "CONTACTED").purposeKey).toBe("attach.purpose.whatsapp");
    expect(evidenceRule("call", "NEW", "PROPOSAL").purposeKey).toBe("attach.purpose.call");
    expect(evidenceRule("call", "CONTACTED", "PROPOSAL").purposeKey).toBe("attach.purpose.PROPOSAL");
    expect(evidenceRule("email", "NEW", "WON").purposeKey).toBe("attach.purpose.WON");
    expect(evidenceRule(null, "QUALIFIED", "LOST").purposeKey).toBe("attach.purpose.LOST");
    expect(evidenceRule("email", "CONTACTED", null).purposeKey).toBe("attach.purpose.email");
    expect(evidenceRule("meeting", "CONTACTED", null).purposeKey).toBe("attach.purpose.contact");
    expect(evidenceRule(null, "NEW", "CONTACTED").purposeKey).toBe("attach.purpose.contact");
  });

  it("Kazanıldı için tutar, Kaybedildi için neden zorunlu; ileri saat reddi", () => {
    const won = {
      ...retarget({ ...initialState(FORM, RULES), outcome: "agreed" }, FORM, RULES),
      stage: "WON" as const,
      note: "Anlaştık",
    };
    expect(saveBlockers(won, FORM, RULES, Date.parse(FORM.now), 1)).toEqual(["contact.needAmount"]);
    expect(buildBody({ ...won, amount: "12.500,5".replace(".", "") }, FORM, RULES).stage).toMatchObject({
      target: "WON",
      value: { amount: 12500.5, currency: "EUR" },
    });
    const lost = {
      ...retarget({ ...initialState(FORM, RULES), outcome: "negative" }, FORM, RULES),
      note: "İlgilenmiyor",
    };
    expect(saveBlockers(lost, FORM, RULES, Date.parse(FORM.now))).toEqual([
      "contact.needReason",
      "contact.needLostNote",
    ]);
    expect(
      saveBlockers({ ...lost, lostReason: "competitor", lostNote: "  " }, FORM, RULES, Date.parse(FORM.now)),
    ).toEqual(["contact.needLostNote"]);
    expect(
      saveBlockers({ ...lost, lostReason: "competitor", lostNote: "Rakibi seçti" }, FORM, RULES, Date.parse(FORM.now)),
    ).toEqual([]);
    const future = { ...initialState(FORM, RULES), occurredAt: "2026-11-10T14:00" };
    expect(saveBlockers(future, FORM, RULES, Date.parse(FORM.now))).toContain("contact.futureTime");
  });

  it("yönetici dosya ve Kaybedildi notundan muaf; neden ve tutar ona da zorunlu (2026-12-11)", () => {
    const at = Date.parse(FORM.now);
    expect(evidenceRule("whatsapp", "NEW", "CONTACTED", true).required).toBe(false);
    expect(evidenceRule("whatsapp", "NEW", "CONTACTED", false).required).toBe(true);
    const wa = initialState(FORM, RULES, { type: "whatsapp" });
    expect(saveBlockers(wa, FORM, RULES, at, 0, true)).toEqual([]);
    const lost = retarget({ ...initialState(FORM, RULES), outcome: "negative" }, FORM, RULES);
    expect(saveBlockers(lost, FORM, RULES, at, 0, true)).toEqual(["contact.needReason"]);
    expect(saveBlockers({ ...lost, lostReason: "competitor" }, FORM, RULES, at, 0, true)).toEqual([]);
    const won = {
      ...retarget({ ...initialState(FORM, RULES), outcome: "agreed" }, FORM, RULES),
      stage: "WON" as const,
    };
    expect(saveBlockers(won, FORM, RULES, at, 0, true)).toEqual(["contact.needAmount"]);
  });

  it("müşteri durumu yalnız konuşulan temasta; 'İlgisiz' her önerinin önünde sabit Kaybedildi'dir, not zorunlu", () => {
    const at = Date.parse(FORM.now);
    const s = initialState(FORM, RULES);
    expect(showsStatus(FORM, s, RULES)).toBe(false);
    const talked = retarget({ ...s, type: "call", outcome: "reply_received" }, FORM, RULES);
    expect(showsStatus(FORM, talked, RULES)).toBe(true);
    for (const outcome of ["reply_received", "proposal_sent", "negative", "agreed"] as const) {
      const st = setStatus(retarget({ ...s, outcome }, FORM, RULES), "not_interested", RULES);
      expect(stageChoice(st, FORM, RULES)).toMatchObject({ selected: "LOST", locked: true });
      // Neden önseçili, dosya istenmez; yalnız not eksik.
      expect(saveBlockers(st, FORM, RULES, at, 0)).toEqual(["contact.needLostNote"]);
      expect(buildBody({ ...st, lostNote: " Vazgeçti " }, FORM, RULES)).toMatchObject({
        customerStatus: "not_interested",
        stage: { target: "LOST", lostReasonCode: "not_interested", lostNote: "Vazgeçti" },
      });
    }
  });

  it("'İlgisiz' önseçtiği nedeni geri alır; elle seçilen neden kalır", () => {
    const s = setStatus(initialState(FORM, RULES), "not_interested", RULES);
    expect(s.lostReason).toBe("not_interested");
    expect(setStatus(s, "interested", RULES).lostReason).toBe("");
    expect(setStatus({ ...s, lostReason: "competitor" }, "interested", RULES).lostReason).toBe("competitor");
  });

  describe("hücreden açılış", () => {
    const TWO: ContactFormDto = {
      ...FORM,
      openActivities: [
        { id: "c1", type: "call", subject: "Arama", dueAt: "2026-11-09T06:00:00Z" },
        { id: "w1", type: "whatsapp", subject: "WhatsApp", dueAt: "2026-11-10T06:00:00Z" },
      ],
      completableId: "c1",
      completableByType: { call: "c1", whatsapp: "w1", email: "c1" },
      defaultType: "call",
    };
    const free = { presetOutcome: undefined, planLocked: false };

    it("seçili kanalın planı tamamlanır, son kanalın planı değil", () => {
      expect(initialState(TWO, RULES, { type: "whatsapp" }).activityId).toBe("w1");
      expect(initialState(TWO, RULES).activityId).toBe("c1");
      expect(initialState(TWO, RULES, { type: "whatsapp", activityId: "c1" }).activityId).toBe("c1");
    });

    it("kanal değişince hücreden gelen sonuç kalır, plan yeni kanala göre seçilir", () => {
      const s = initialState(TWO, RULES, { type: "call", outcome: "proposal_sent" });
      const next = changeChannel(s, "whatsapp", TWO, RULES, { presetOutcome: "proposal_sent", planLocked: false });
      expect(next).toMatchObject({ type: "whatsapp", outcome: "proposal_sent", activityId: "w1" });
      expect(effectiveTarget(next, TWO, RULES)).toBe("PROPOSAL");
    });

    it("kullanıcı sonucu değiştirdiyse kanal varsayılanı geçerli; elle seçilen plan korunur", () => {
      const s = {
        ...initialState(TWO, RULES, { type: "call", outcome: "proposal_sent" }),
        outcome: "follow_up" as const,
      };
      expect(
        changeChannel(s, "whatsapp", TWO, RULES, { presetOutcome: "proposal_sent", planLocked: true }),
      ).toMatchObject({
        outcome: "awaiting_reply",
        activityId: "c1",
      });
      expect(changeChannel(s, "email", TWO, RULES, free).outcome).toBe("awaiting_reply");
    });

    it("plan seçimi kanalı plana çevirir, hücreden gelen sonucu silmez", () => {
      const s = initialState(TWO, RULES, { type: "whatsapp", outcome: "reply_received" });
      const plan = { id: "c1", type: "call" as const };
      expect(pickPlan(s, plan, TWO, RULES, "reply_received")).toMatchObject({
        activityId: "c1",
        type: "call",
        outcome: "reply_received",
      });
      expect(pickPlan(s, plan, TWO, RULES, undefined).outcome).toBe("awaiting_reply");
    });

    it("okunamayan teklif tutarı kaydı durdurur; boş ya da geçerli tutar durdurmaz", () => {
      const s = { ...initialState(FORM, RULES, { outcome: "proposal_sent" }), note: "Teklif gitti" };
      const at = Date.parse(FORM.now);
      expect(saveBlockers({ ...s, amount: "12.500,00" }, FORM, RULES, at)).toEqual(["contact.badAmount"]);
      expect(saveBlockers({ ...s, amount: "" }, FORM, RULES, at)).toEqual([]);
      expect(saveBlockers({ ...s, amount: "12500,50" }, FORM, RULES, at)).toEqual([]);
    });
  });

  describe("müşteri durumu → pano (2026-12-01)", () => {
    it("statusStage: yalnız ileri, kapanmış lead'e dokunmaz; İlgisiz her açık aşamadan Kaybedildi", () => {
      expect(statusStage(RULES, "interested", "NEW")).toBe("QUALIFIED");
      expect(statusStage(RULES, "buyer_ready", "CONTACTED")).toBe("QUALIFIED");
      expect(statusStage(RULES, "interested", "QUALIFIED")).toBeNull();
      expect(statusStage(RULES, "interested", "PROPOSAL")).toBeNull();
      expect(statusStage(RULES, "interested", "LOST")).toBeNull();
      expect(statusStage(RULES, "not_interested", "NEW")).toBe("LOST");
      expect(statusStage(RULES, "not_interested", "PROPOSAL")).toBe("LOST");
      expect(statusStage(RULES, "not_interested", "WON")).toBeNull();
      expect(statusStage(RULES, null, "NEW")).toBeNull();
    });

    it("Dönüş alındı + İlgili: aşama satırı Üzerinde çalışılıyor (sabit); gövdede durum ve aşama", () => {
      const s = { ...initialState(FORM, RULES, { type: "call", outcome: "reply_received" }), status: "interested" };
      expect(effectiveTarget(s, FORM, RULES)).toBe("QUALIFIED");
      expect(buildBody(s, FORM, RULES)).toMatchObject({ customerStatus: "interested", stage: { target: "QUALIFIED" } });
    });

    it("teklif sonucu daha ileri: Teklif kalır; Anlaşma işaretlenmezse Üzerinde çalışılıyor", () => {
      const p = { ...initialState(FORM, RULES, { type: "call", outcome: "proposal_sent" }), status: "interested" };
      expect(effectiveTarget(p, FORM, RULES)).toBe("PROPOSAL");
      const a = { ...initialState(FORM, RULES, { type: "call", outcome: "agreed" }), status: "buyer_ready" };
      expect(effectiveTarget(a, FORM, RULES)).toBe("QUALIFIED");
      expect(effectiveTarget({ ...a, stage: "WON" }, FORM, RULES)).toBe("WON");
    });

    it("durum değişmediyse aşamaya dokunmaz", () => {
      const same = { ...FORM, lead: { ...FORM.lead, customerStatus: "interested" } };
      const s = { ...initialState(same, RULES, { type: "call", outcome: "reply_received" }), status: "interested" };
      const waiting = { ...s, outcome: "awaiting_reply" as const };
      expect(effectiveTarget(waiting, same, RULES)).toBe("CONTACTED");
    });
  });

  describe("sonraki adım kuralı (lead temizliği)", () => {
    const ON = { ...RULES, requireNextStep: true };
    // Tek açık iş tamamlanıyor, sonraki takip planlanmadı.
    const bare = (form: ContactFormDto, outcome: "awaiting_reply" | "reply_received") => ({
      ...initialState(form, ON, { type: "call", outcome }),
      activityId: "a1",
      planNext: false,
    });

    it("dönüş vermemiş lead'de zincir hatırlatır: cevapsız temasta takip istenmez", () => {
      expect(needsNext(bare(FORM, "awaiting_reply"), FORM, ON)).toBe(false);
    });

    it("bu kayıt dönüşse ya da lead daha önce dönüş verdiyse takip istenir", () => {
      expect(needsNext(bare(FORM, "reply_received"), FORM, ON)).toBe(true);
      const replied = { ...FORM, lead: { ...FORM.lead, replyChain: false } };
      expect(needsNext(bare(replied, "awaiting_reply"), replied, ON)).toBe(true);
      expect(saveBlockers(bare(replied, "awaiting_reply"), replied, ON, Date.now())).toContain("contact.needNext");
    });

    it("yönetici, kural kapalıyken ve başka açık iş kalırken takip istenmez", () => {
      const replied = { ...FORM, lead: { ...FORM.lead, replyChain: false } };
      expect(needsNext(bare(replied, "reply_received"), replied, ON, true)).toBe(false);
      expect(needsNext(bare(replied, "reply_received"), replied, RULES)).toBe(false);
      const two = {
        ...replied,
        openActivities: [
          ...replied.openActivities,
          { id: "a2", type: "meeting" as const, subject: "Toplantı", dueAt: "2026-11-20T06:00:00Z" },
        ],
      };
      expect(needsNext(bare(two, "reply_received"), two, ON)).toBe(false);
    });
  });
});
