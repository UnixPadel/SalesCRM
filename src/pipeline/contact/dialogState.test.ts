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
  setReplied,
  setStatus,
  showsStatus,
  stageLineView,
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
const outcomes = (type: "call" | "whatsapp") => ({
  awaiting_reply: row({ target: "CONTACTED", mode: "unchecked" }),
  reply_received: row({ target: "CONTACTED", mode: "checked" }),
  follow_up: row({ target: "CONTACTED", mode: "checked_if_replied" }),
  proposal_sent: row({ target: "PROPOSAL", mode: "fixed" }, false),
  negative: row({ target: "LOST", mode: "fixed" }, false),
  agreed: row({ target: "WON", mode: "unchecked" }, false),
  ...(type ? {} : {}),
});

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
  now: "2026-11-10T10:00:00Z",
  timeZone: "Europe/Istanbul",
};

describe("dialogState", () => {
  it("başlangıç: tamamlanacak plan ve kanalı; kanalın varsayılan sonucu; takip açık", () => {
    const s = initialState(FORM, RULES);
    expect(s).toMatchObject({ activityId: "a1", type: "whatsapp", outcome: "awaiting_reply", planNext: true });
    expect(effectiveTarget(s, FORM, RULES)).toBeNull();
  });

  it("aşama satırı modları: checked önseçili, unchecked değil, checked_if_replied cevapla birlikte", () => {
    const base = initialState(FORM, RULES, { type: "call" });
    const replied = retarget({ ...base, outcome: "reply_received" }, FORM, RULES);
    expect(effectiveTarget(replied, FORM, RULES)).toBe("CONTACTED");
    const follow = retarget({ ...base, outcome: "follow_up" }, FORM, RULES);
    // Telefonda "Müşteri cevap verdi" işaretli gelir → aşama satırı da işaretli.
    expect(follow.replied).toBe(true);
    expect(effectiveTarget(follow, FORM, RULES)).toBe("CONTACTED");
    expect(effectiveTarget(setReplied(follow, false, FORM), FORM, RULES)).toBeNull();
  });

  it("Teklif gönderildi: aşama sabit; takip elle planlanabilir (otomatik teklif takibi yok), önerilmediği için next yok", () => {
    const s = retarget({ ...initialState(FORM, RULES), outcome: "proposal_sent" }, FORM, RULES);
    expect(stageLineView(s, FORM, RULES)).toEqual({ target: "PROPOSAL", mode: "fixed" });
    expect(nextBlocked(s, FORM, RULES)).toBeNull();
    const body = buildBody(s, FORM, RULES);
    expect(body.stage).toEqual({ target: "PROPOSAL" });
    expect(body.next).toBeNull();
  });

  it("görüşme notu isteğe bağlı: boş ya da yalnız boşluk not kaydı durdurmaz", () => {
    const s = initialState(FORM, RULES);
    const at = Date.parse(FORM.now);
    // "Dönüş alındı mı?" sorusu ayrı test edilir; burada cevaplanmış sayılır.
    const answered = { ...s, stageChecked: false };
    expect(saveBlockers(answered, FORM, RULES, at)).toEqual([]);
    expect(saveBlockers({ ...answered, note: "   " }, FORM, RULES, at)).toEqual([]);
    expect(buildBody({ ...answered, note: "   " }, FORM, RULES).note).toBe("");
    expect(saveBlockers({ ...answered, note: "Fiyat listesi istedi" }, FORM, RULES, at)).toEqual([]);
  });

  it("ekran görüntüsü yalnız ilk iletişimde zorunlu: Yeni lead'den çıkarken dosyasız kayıt durur", () => {
    const at = Date.parse(FORM.now);
    const yes = { ...initialState(FORM, RULES, { type: "whatsapp" }), stageChecked: true };
    expect(buildBody(yes, FORM, RULES).stage).toEqual({ target: "CONTACTED" });
    expect(saveBlockers(yes, FORM, RULES, at, 0)).toEqual(["contact.needFile"]);
    expect(saveBlockers(yes, FORM, RULES, at, 1)).toEqual([]);
    // Lead Yeni lead'de kalıyorsa istenmez.
    expect(saveBlockers({ ...yes, stageChecked: false }, FORM, RULES, at, 0)).toEqual([]);
    // Sonraki kayıtlar: lead artık İletişim kuruldu'da.
    const later = { ...FORM, lead: { ...FORM.lead, currentStage: "CONTACTED" as const } };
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

  it("'Dönüş alındı mı?': önseçili değilse cevapsız başlar ve kaydı durdurur; Evet aşamayı taşır, Hayır taşımaz", () => {
    const at = Date.parse(FORM.now);
    const base = { ...initialState(FORM, RULES, { type: "call" }), note: "Arandı" };
    // İşaretsiz gelen satır (Dönüş bekleniyor): cevap yok, Kaydet pasif.
    const waiting = retarget({ ...base, outcome: "awaiting_reply" }, FORM, RULES);
    expect(waiting.stageChecked).toBeNull();
    expect(saveBlockers(waiting, FORM, RULES, at)).toEqual(["contact.needReplyAnswer"]);
    const no = { ...waiting, stageChecked: false };
    expect(saveBlockers(no, FORM, RULES, at)).toEqual([]);
    expect(buildBody(no, FORM, RULES).stage).toBeUndefined();
    const yes = { ...waiting, stageChecked: true };
    expect(saveBlockers(yes, FORM, RULES, at)).toEqual([]);
    expect(buildBody(yes, FORM, RULES).stage).toEqual({ target: "CONTACTED" });
    // İşaretli gelen satır (Dönüş alındı): Evet önseçili, engel yok.
    const replied = retarget({ ...base, outcome: "reply_received" }, FORM, RULES);
    expect(replied.stageChecked).toBe(true);
    expect(saveBlockers(replied, FORM, RULES, at)).toEqual([]);
    // Takip edilecek: "Müşteri cevap verdi" ile Evet; işaret kalkınca yeniden cevapsız.
    const follow = retarget({ ...base, outcome: "follow_up" }, FORM, RULES);
    expect(follow.stageChecked).toBe(true);
    const unflagged = setReplied(follow, false, FORM);
    expect(unflagged.stageChecked).toBeNull();
    expect(saveBlockers(unflagged, FORM, RULES, at)).toEqual(["contact.needReplyAnswer"]);
    // Onay kutusu olan satırlar (Kazanıldı) cevapsız olmaz.
    const agreed = retarget({ ...base, outcome: "agreed" }, FORM, RULES);
    expect(agreed.stageChecked).toBe(false);
    // Kazanıldı seçilmese de Yeni lead'den çıkar (2026-12-03).
    expect(effectiveTarget(agreed, FORM, RULES)).toBe("CONTACTED");
    expect(saveBlockers(agreed, FORM, RULES, at)).toEqual([]);
  });

  it("Kazanıldı için tutar, Kaybedildi için neden zorunlu; ileri saat reddi", () => {
    const won = {
      ...retarget({ ...initialState(FORM, RULES), outcome: "agreed" }, FORM, RULES),
      stageChecked: true,
      note: "Anlaştık",
    };
    expect(saveBlockers(won, FORM, RULES, Date.parse(FORM.now))).toEqual(["contact.needAmount"]);
    expect(buildBody({ ...won, amount: "12.500,5".replace(".", "") }, FORM, RULES).stage).toMatchObject({
      target: "WON",
      value: { amount: 12500.5, currency: "EUR" },
    });
    const lost = {
      ...retarget({ ...initialState(FORM, RULES), outcome: "negative" }, FORM, RULES),
      stageChecked: true,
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

  it("yönetici dosya, dönüş sorusu ve Kaybedildi notundan muaf; neden ve tutar ona da zorunlu (2026-12-11)", () => {
    const at = Date.parse(FORM.now);
    expect(evidenceRule("whatsapp", "NEW", "CONTACTED", true).required).toBe(false);
    expect(evidenceRule("whatsapp", "NEW", "CONTACTED", false).required).toBe(true);
    const wa = { ...initialState(FORM, RULES, { type: "whatsapp" }), stageChecked: true };
    expect(saveBlockers(wa, FORM, RULES, at, 0, true)).toEqual([]);
    const waiting = retarget(
      { ...initialState(FORM, RULES, { type: "call" }), outcome: "awaiting_reply" },
      FORM,
      RULES,
    );
    expect(saveBlockers(waiting, FORM, RULES, at, 0, true)).toEqual([]);
    // Cevapsız soru "hayır" gibidir: aşama satırı uygulanmaz.
    expect(buildBody(waiting, FORM, RULES).stage).toBeUndefined();
    const lost = {
      ...retarget({ ...initialState(FORM, RULES), outcome: "negative" }, FORM, RULES),
      stageChecked: true,
    };
    expect(saveBlockers(lost, FORM, RULES, at, 0, true)).toEqual(["contact.needReason"]);
    expect(saveBlockers({ ...lost, lostReason: "competitor" }, FORM, RULES, at, 0, true)).toEqual([]);
    const won = { ...retarget({ ...initialState(FORM, RULES), outcome: "agreed" }, FORM, RULES), stageChecked: true };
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
      expect(stageLineView(st, FORM, RULES)).toEqual({ target: "LOST", mode: "fixed" });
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
      expect(stageLineView(s, FORM, RULES)).toEqual({ target: "QUALIFIED", mode: "fixed" });
      expect(effectiveTarget(s, FORM, RULES)).toBe("QUALIFIED");
      expect(buildBody(s, FORM, RULES)).toMatchObject({ customerStatus: "interested", stage: { target: "QUALIFIED" } });
    });

    it("teklif sonucu daha ileri: Teklif kalır; Anlaşma işaretlenmezse Üzerinde çalışılıyor", () => {
      const p = { ...initialState(FORM, RULES, { type: "call", outcome: "proposal_sent" }), status: "interested" };
      expect(effectiveTarget(p, FORM, RULES)).toBe("PROPOSAL");
      const a = { ...initialState(FORM, RULES, { type: "call", outcome: "agreed" }), status: "buyer_ready" };
      expect(stageLineView(a, FORM, RULES)).toEqual({ target: "WON", mode: "unchecked" });
      expect(effectiveTarget(a, FORM, RULES)).toBe("QUALIFIED");
      expect(effectiveTarget({ ...a, stageChecked: true }, FORM, RULES)).toBe("WON");
    });

    it("durum değişmediyse aşamaya dokunmaz", () => {
      const same = { ...FORM, lead: { ...FORM.lead, customerStatus: "interested" } };
      const s = { ...initialState(same, RULES, { type: "call", outcome: "reply_received" }), status: "interested" };
      expect(stageLineView(s, same, RULES)).toEqual({ target: "CONTACTED", mode: "checked" });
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
