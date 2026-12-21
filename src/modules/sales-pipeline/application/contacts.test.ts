import { beforeEach, describe, expect, it } from "vitest";
import { MINUTE, unwrap } from "../../shared/kernel";
import { NO_CONTACT_FIELDS } from "../domain";
import { contactStageTargets } from "./contacts";
import { testDeps, type TestHarness } from "./fakes";
import { createSalesPipeline, type SalesPipeline } from "./index";

/** Faz 7g S3: "Temas kaydet" komutları (iş emri §4.1, §7 S3). */
const ADMIN = { userId: "admin", isAdmin: true };
const REP = { userId: "rep-1", isAdmin: false };
const REP2 = { userId: "rep-2", isAdmin: false };

let h: TestHarness;
let sp: SalesPipeline;

const newLead = async (actor = REP, over: Record<string, unknown> = {}) =>
  unwrap(
    await sp.createLead.execute({
      source: "manual",
      fullName: "Temas Testi",
      email: "temas@example.com",
      country: "TR",
      actor,
      ...over,
    }),
  ).lead;

const errCode = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);

beforeEach(() => {
  // 10:00Z = 13:00 İstanbul.
  h = testDeps();
  sp = createSalesPipeline(h);
});

describe("LogContact", () => {
  it("yeni kayıt: tamamlanmış satır + sonraki takip; ilk temas (cevapsız da) İletişim kuruldu'ya taşır, durum dokunulmaz", async () => {
    const lead = await newLead();
    const r = unwrap(
      await sp.logContact.execute({
        leadId: lead.id,
        actor: REP,
        type: "whatsapp",
        outcome: "awaiting_reply",
        note: "Katalog gönderildi",
        next: { type: "whatsapp", dueAt: new Date("2026-03-03T06:00:00Z") },
      }),
    );
    expect(r.activity).toMatchObject({
      type: "whatsapp",
      outcome: "awaiting_reply",
      resultNote: "Katalog gönderildi",
      doneByUserId: "rep-1",
      logId: r.logId,
      subject: "WhatsApp",
    });
    expect(r.activity.doneAt).toEqual(h.clock.now());
    expect(r.next).toMatchObject({ type: "whatsapp", doneAt: null, nextOfLogId: r.logId });
    // Selam verdik → İletişim kuruldu (2026-12-01): istemci aşama göndermese de.
    expect(r.stage).not.toBeNull();
    expect(r.undoUntil.getTime() - h.clock.now().getTime()).toBe(10 * MINUTE);
    expect(h.uow.state.leads[0]).toMatchObject({ currentStage: "CONTACTED", customerStatus: null });
    expect(h.uow.state.contactLogs).toHaveLength(1);
    // Geri al temasla birlikte aşamayı da geri çevirir.
    expect(unwrap(await sp.undoLogContact.execute({ logId: r.logId, actor: REP }))).toEqual({
      undone: true,
      stageUndone: true,
    });
    expect(h.uow.state.leads[0]?.currentStage).toBe("NEW");
  });

  it("hızlı kayıt da ilk temasta İletişim kuruldu'ya taşır; İletişim kuruldu'daki ikinci temas aşamaya dokunmaz", async () => {
    const lead = await newLead();
    const quick = unwrap(
      await sp.logContact.execute({
        leadId: lead.id,
        actor: REP,
        type: "call",
        outcome: "awaiting_reply",
        quick: true,
      }),
    );
    expect(quick.stage).not.toBeNull();
    expect(h.uow.state.leads[0]?.currentStage).toBe("CONTACTED");
    const second = unwrap(
      await sp.logContact.execute({ leadId: lead.id, actor: REP, type: "call", outcome: "awaiting_reply" }),
    );
    expect(second.stage).toBeNull();
  });

  it("plan tamamlama: tür değişir, konu kalır; geri almada tür ve konu geri yazılır, plan yeniden açılır", async () => {
    const lead = await newLead();
    const plan = unwrap(
      await sp.addActivity.execute({
        leadId: lead.id,
        type: "call",
        subject: "Fiyat görüşmesi",
        dueAt: new Date("2026-03-01T07:00:00Z"),
        actor: REP,
      }),
    );
    const r = unwrap(
      await sp.logContact.execute({
        leadId: lead.id,
        actor: REP,
        activityId: plan.id,
        type: "whatsapp",
        outcome: "reply_received",
      }),
    );
    expect(r.activity).toMatchObject({ id: plan.id, type: "whatsapp", subject: "Fiyat görüşmesi" });
    expect(h.uow.state.activities.find((a) => a.id === plan.id)?.doneAt).not.toBeNull();
    unwrap(await sp.undoLogContact.execute({ logId: r.logId, actor: REP }));
    const back = h.uow.state.activities.find((a) => a.id === plan.id);
    expect(back).toMatchObject({ type: "call", subject: "Fiyat görüşmesi", doneAt: null, outcome: null, logId: null });
    expect(h.uow.state.contactLogs).toHaveLength(0);
  });

  it("quick: bugün vadeli aynı kanal planı tamamlanır, gelecek planı tamamlanmaz; takip işi açılmaz", async () => {
    const lead = await newLead();
    const future = unwrap(
      await sp.addActivity.execute({
        leadId: lead.id,
        type: "whatsapp",
        dueAt: new Date("2026-03-05T07:00:00Z"),
        actor: REP,
      }),
    );
    const r1 = unwrap(
      await sp.logContact.execute({
        leadId: lead.id,
        actor: REP,
        type: "whatsapp",
        outcome: "awaiting_reply",
        quick: true,
      }),
    );
    expect(r1.activity.id).not.toBe(future.id);
    // 2026-12-01: hızlı kayıt sonraki takip açmaz; hatırlatmayı dönüş zinciri yapar.
    expect(r1.next).toBeNull();

    const today = unwrap(
      await sp.addActivity.execute({
        leadId: lead.id,
        type: "whatsapp",
        dueAt: new Date("2026-03-01T15:00:00Z"),
        actor: REP,
      }),
    );
    const r2 = unwrap(
      await sp.logContact.execute({
        leadId: lead.id,
        actor: REP,
        type: "whatsapp",
        outcome: "awaiting_reply",
        quick: true,
      }),
    );
    // Bugün vadeli plan tamamlanır, gelecekteki plan açık kalır.
    expect(r2.activity.id).toBe(today.id);
    expect(h.uow.state.activities.find((a) => a.id === future.id)?.doneAt).toBeNull();
  });

  it("havuz lead'i: satışçı kaydedince ona atanır ve LeadAssigned yayınlanır", async () => {
    const lead = await newLead(ADMIN, { assignedUserId: null });
    expect(lead.assignedUserId).toBeNull();
    // İletişim kuruldu'daki havuz lead'i: temas aşamaya dokunmaz, atamayı kaydın kendisi yapar.
    unwrap(await sp.changeLeadStage.execute({ leadId: lead.id, target: "CONTACTED", actor: ADMIN }));
    h.events.published = [];
    const r = unwrap(
      await sp.logContact.execute({ leadId: lead.id, actor: REP, type: "call", outcome: "awaiting_reply" }),
    );
    expect(r.assignedTo).toBe("rep-1");
    expect(h.uow.state.contactLogs[0]?.assignedOnLog).toBe(true);
    expect(h.events.published.map((e) => e.type)).toEqual(["LeadAssigned"]);
  });

  it("doğrulama: ileri tarih, 2024 öncesi, başkasının lead'i, açık olmayan iş, geçmiş takip", async () => {
    const lead = await newLead();
    const base = { leadId: lead.id, actor: REP, type: "call", outcome: "awaiting_reply" } as const;
    expect(errCode(await sp.logContact.execute({ ...base, occurredAt: new Date("2026-03-01T10:30:00Z") }))).toBe(
      "contact.future",
    );
    expect(errCode(await sp.logContact.execute({ ...base, occurredAt: new Date("2023-12-31T12:00:00Z") }))).toBe(
      "contact.too_old",
    );
    expect(errCode(await sp.logContact.execute({ ...base, actor: REP2 }))).toBe("lead.forbidden");
    expect(errCode(await sp.logContact.execute({ ...base, activityId: "yok" }))).toBe("contact.activity_not_open");
    expect(
      errCode(
        await sp.logContact.execute({ ...base, next: { type: "call", dueAt: new Date("2026-02-27T09:00:00Z") } }),
      ),
    ).toBe("contact.next_past");
    expect(errCode(await sp.logContact.execute({ ...base, customerStatus: "olmayan" }))).toBe("lead.customer_status");
    expect(h.uow.state.contactLogs).toHaveLength(0);
    expect(h.uow.state.activities).toHaveLength(0);
  });

  it("Teklif gönderildi: aşama zorunlu (fixed), PROPOSAL'a geçer; otomatik takip yok, elle takip planlanabilir", async () => {
    const lead = await newLead();
    const base = { leadId: lead.id, actor: REP, type: "email", outcome: "proposal_sent" } as const;
    expect(errCode(await sp.logContact.execute(base))).toBe("contact.proposal_stage_required");
    const r = unwrap(
      await sp.logContact.execute({
        ...base,
        stage: { target: "PROPOSAL" },
        next: { type: "call", dueAt: new Date("2026-03-04T06:00:00Z") },
      }),
    );
    expect(r.stage?.changeId).toBeTruthy();
    expect(h.uow.state.leads[0]?.currentStage).toBe("PROPOSAL");
    const open = h.uow.state.activities.filter((a) => a.doneAt === null);
    expect(open.map((a) => [a.type, a.autoCreated])).toEqual([["call", false]]);

    // Kapanış hedefinde sonraki takip yine reddedilir.
    expect(
      errCode(
        await sp.logContact.execute({
          leadId: lead.id,
          actor: REP,
          type: "call",
          outcome: "agreed",
          stage: { target: "WON", value: { amount: 1000, currency: "EUR" } },
          next: { type: "call", dueAt: new Date("2026-03-04T06:00:00Z") },
        }),
      ),
    ).toBe("contact.next_with_stage");
  });

  it("izinsiz aşama hedefi reddedilir; aşama hatası olursa hiçbir şey yazılmaz", async () => {
    const lead = await newLead();
    // Teklif gönderildi tabandır: daha gerideki açık aşama seçilemez.
    expect(
      errCode(
        await sp.logContact.execute({
          leadId: lead.id,
          actor: REP,
          type: "call",
          outcome: "proposal_sent",
          stage: { target: "QUALIFIED" },
        }),
      ),
    ).toBe("contact.stage_not_allowed");
    // Anlaşma → WON izinli, ama tutar yok: ChangeLeadStage hatası olduğu gibi döner.
    expect(
      errCode(
        await sp.logContact.execute({
          leadId: lead.id,
          actor: REP,
          type: "meeting",
          outcome: "agreed",
          stage: { target: "WON" },
        }),
      ),
    ).toBe("stage.value_required");
    expect(h.uow.state.contactLogs).toHaveLength(0);
    expect(h.uow.state.leads[0]?.currentStage).toBe("NEW");
  });

  it("Aşama satırı (2026-12-21): sonuçtan bağımsız her ileri sütun seçilir; iş tamamlanır, geri al hepsini döndürür", async () => {
    const lead = await newLead();
    unwrap(await sp.logContact.execute({ leadId: lead.id, actor: REP, type: "call", outcome: "awaiting_reply" }));
    expect(h.uow.state.leads[0]?.currentStage).toBe("CONTACTED");
    const plan = unwrap(
      await sp.addActivity.execute({
        leadId: lead.id,
        actor: REP,
        type: "call",
        dueAt: new Date("2026-03-04T06:00:00Z"),
      }),
    );
    const base = {
      leadId: lead.id,
      actor: REP,
      activityId: plan.id,
      type: "call",
      outcome: "awaiting_reply",
    } as const;
    // Kaybedildi'nin kendi kuralları geçerli: neden ve not.
    expect(errCode(await sp.logContact.execute({ ...base, stage: { target: "LOST" } }))).toBe("stage.reason_required");
    expect(h.uow.state.activities.find((a) => a.id === plan.id)?.doneAt).toBeNull();
    const r = unwrap(
      await sp.logContact.execute({
        ...base,
        stage: { target: "LOST", lostReasonCode: "competitor", lostNote: "Ulaşılamadı, rakiple anlaşmış" },
      }),
    );
    expect(h.uow.state.leads[0]?.currentStage).toBe("LOST");
    expect(h.uow.state.activities.find((a) => a.id === plan.id)?.doneAt).not.toBeNull();
    unwrap(await sp.undoLogContact.execute({ logId: r.logId, actor: REP }));
    expect(h.uow.state.leads[0]?.currentStage).toBe("CONTACTED");
    expect(h.uow.state.activities.find((a) => a.id === plan.id)?.doneAt).toBeNull();
    // Bulunduğu aşama = "aynı kalsın"; Dönüş bekleniyor ile Kazanıldı da seçilir (tutar zorunlu).
    unwrap(await sp.logContact.execute({ ...base, activityId: undefined, stage: { target: "CONTACTED" } }));
    expect(h.uow.state.leads[0]?.currentStage).toBe("CONTACTED");
    expect(errCode(await sp.logContact.execute({ ...base, stage: { target: "WON" } }))).toBe("stage.value_required");
    unwrap(
      await sp.logContact.execute({ ...base, stage: { target: "WON", value: { amount: 1000, currency: "EUR" } } }),
    );
    expect(h.uow.state.leads[0]?.currentStage).toBe("WON");
  });

  it("contactStageTargets: taban ve kilit", () => {
    expect(contactStageTargets("awaiting_reply", "CONTACTED")).toEqual(["QUALIFIED", "PROPOSAL", "WON", "LOST"]);
    expect(contactStageTargets("awaiting_reply", "NEW")).toEqual(["CONTACTED", "QUALIFIED", "PROPOSAL", "WON", "LOST"]);
    expect(contactStageTargets("reply_received", "NEW")).toEqual(["QUALIFIED", "PROPOSAL", "WON", "LOST"]);
    expect(contactStageTargets("proposal_sent", "CONTACTED")).toEqual(["PROPOSAL", "WON", "LOST"]);
    expect(contactStageTargets("negative", "PROPOSAL")).toEqual(["LOST"]);
    expect(contactStageTargets("reply_received", "QUALIFIED", true)).toEqual(["LOST"]);
    expect(contactStageTargets("agreed", "WON")).toEqual([]);
  });

  it("temas yazımı patlarsa aşama telafi edilir", async () => {
    const lead = await newLead();
    const original = h.uow.run.bind(h.uow);
    // Temas kaydı yazımı patlar; aşama değişikliği (kendi işlemi) ve telafisi contact_logs'a yazmaz.
    h.uow.run = (fn) =>
      original((repos) =>
        fn({
          ...repos,
          contactLogs: {
            ...repos.contactLogs,
            insert: async () => {
              throw new Error("disk dolu");
            },
          },
        }),
      );
    await expect(
      sp.logContact.execute({
        leadId: lead.id,
        actor: REP,
        type: "call",
        outcome: "awaiting_reply",
        stage: { target: "CONTACTED" },
      }),
    ).rejects.toThrow("disk dolu");
    h.uow.run = original;
    expect(h.uow.state.leads[0]?.currentStage).toBe("NEW");
    expect(h.uow.state.contactLogs).toHaveLength(0);
  });

  it("Dönüş alındı tek başına Üzerinde çalışılıyor'a taşır; İletişim kuruldu'ya bırakılamaz (2026-12-16)", async () => {
    const lead = await newLead();
    expect(
      errCode(
        await sp.logContact.execute({
          leadId: lead.id,
          actor: REP,
          type: "call",
          outcome: "reply_received",
          stage: { target: "CONTACTED" },
        }),
      ),
    ).toBe("contact.stage_not_allowed");
    // İstemci aşama göndermese de (hızlı kayıt dahil) sabit satır uygulanır.
    unwrap(
      await sp.logContact.execute({
        leadId: lead.id,
        actor: REP,
        type: "whatsapp",
        outcome: "reply_received",
        quick: true,
      }),
    );
    expect(h.uow.state.leads[0]?.currentStage).toBe("QUALIFIED");
    expect(h.uow.state.events.map((e) => [e.stageCode, e.origin])).toEqual([
      ["NEW", "system"],
      ["CONTACTED", "auto_fill"],
      ["QUALIFIED", "manual"],
    ]);
    // Üzerinde çalışılıyor'daki lead'e yeni "Dönüş alındı" aşamayı değiştirmez.
    unwrap(await sp.logContact.execute({ leadId: lead.id, actor: REP, type: "call", outcome: "reply_received" }));
    expect(h.uow.state.leads[0]?.currentStage).toBe("QUALIFIED");
  });

  it("Dönüş alındı + İlgili tek istekte Üzerinde çalışılıyor; geri almada durum ve aşama döner", async () => {
    const lead = await newLead();
    const r = unwrap(
      await sp.logContact.execute({
        leadId: lead.id,
        actor: REP,
        type: "call",
        outcome: "reply_received",
        customerStatus: "interested",
        stage: { target: "CONTACTED" },
      }),
    );
    // Müşteri durumu → pano (2026-12-01): İlgili, İletişim kuruldu önerisinin önüne geçer; İletişim kuruldu otomatik doldurulur.
    expect(h.uow.state.leads[0]).toMatchObject({ currentStage: "QUALIFIED", customerStatus: "interested" });
    expect(h.uow.state.events.map((e) => [e.stageCode, e.origin])).toEqual([
      ["NEW", "system"],
      ["CONTACTED", "auto_fill"],
      ["QUALIFIED", "manual"],
    ]);
    const u = unwrap(await sp.undoLogContact.execute({ logId: r.logId, actor: REP }));
    expect(u).toEqual({ undone: true, stageUndone: true });
    expect(h.uow.state.leads[0]).toMatchObject({ currentStage: "NEW", customerStatus: null });
    expect(h.uow.state.activities.filter((a) => a.doneAt !== null)).toHaveLength(0);
  });

  it("'İlgisiz' seçilince öteki öneri ezilir, neden ve not zorunlu; eksikse temas da yazılmaz", async () => {
    const lead = await newLead();
    const log = (stage: object | undefined) =>
      sp.logContact.execute({
        leadId: lead.id,
        actor: REP,
        type: "call",
        outcome: "reply_received",
        customerStatus: "not_interested",
        ...(stage ? { stage: stage as { target: "LOST" } } : {}),
      });
    expect(errCode(await log(undefined))).toBe("stage.reason_required");
    expect(errCode(await log({ target: "CONTACTED" }))).toBe("stage.reason_required");
    expect(errCode(await log({ target: "LOST", lostReasonCode: "not_interested", lostNote: " " }))).toBe(
      "stage.note_required",
    );
    expect(h.uow.state.leads[0]).toMatchObject({ currentStage: "NEW", customerStatus: null });
    expect(h.uow.state.activities.filter((a) => a.doneAt !== null)).toHaveLength(0);
    // Geri al: lead açık aşamaya dönerken önceki durum yazılır.
    const r = unwrap(await log({ target: "LOST", lostReasonCode: "not_interested", lostNote: "İlgilenmiyor" }));
    expect(h.uow.state.leads[0]).toMatchObject({ currentStage: "LOST", customerStatus: "not_interested" });
    unwrap(await sp.undoLogContact.execute({ logId: r.logId, actor: REP }));
    expect(h.uow.state.leads[0]).toMatchObject({ currentStage: "NEW", customerStatus: null });
  });

  it("'İlgisiz' durumu Kaybedildi'ye izin verir", async () => {
    const lead = await newLead();
    const r = await sp.logContact.execute({
      leadId: lead.id,
      actor: REP,
      type: "call",
      outcome: "reply_received",
      customerStatus: "not_interested",
      stage: { target: "LOST", lostReasonCode: "competitor", lostNote: " Rakip daha ucuz teklif verdi. " },
    });
    expect(r.ok).toBe(true);
    expect(h.uow.state.leads[0]).toMatchObject({ currentStage: "LOST", customerStatus: "not_interested" });
    expect(h.uow.state.events.find((e) => e.stageCode === "LOST")?.lostNote).toBe("Rakip daha ucuz teklif verdi.");
  });

  it("Temas kaydet ile Kaybedildi: açıklama zorunlu (A4); temas da yazılmaz", async () => {
    const lead = await newLead();
    const r = await sp.logContact.execute({
      leadId: lead.id,
      actor: REP,
      type: "call",
      outcome: "negative",
      stage: { target: "LOST", lostReasonCode: "competitor", lostNote: "   " },
    });
    expect(!r.ok && r.error.code).toBe("stage.note_required");
    expect(h.uow.state.leads[0]?.currentStage).toBe("NEW");
    expect(h.uow.state.activities.filter((a) => a.doneAt !== null)).toHaveLength(0);
  });

  it("'Olumsuz' Kaybedildi'dir: aşama gönderilmese de neden ve not ister; ikisi varsa taşır, geri al Yeni lead'e döner", async () => {
    const lead = await newLead();
    const base = { leadId: lead.id, actor: REP, type: "call", outcome: "negative" } as const;
    expect(errCode(await sp.logContact.execute(base))).toBe("stage.reason_required");
    expect(errCode(await sp.logContact.execute({ ...base, stage: { target: "CONTACTED" } }))).toBe(
      "contact.stage_not_allowed",
    );
    expect(h.uow.state.activities.filter((a) => a.doneAt !== null)).toHaveLength(0);
    const r = unwrap(
      await sp.logContact.execute({
        ...base,
        stage: { target: "LOST", lostReasonCode: "competitor", lostNote: "Rakip" },
      }),
    );
    expect(h.uow.state.leads[0]?.currentStage).toBe("LOST");
    expect(unwrap(await sp.undoLogContact.execute({ logId: r.logId, actor: REP })).stageUndone).toBe(true);
    expect(h.uow.state.leads[0]?.currentStage).toBe("NEW");
  });

  it("Yeni lead'de 'Anlaşma sağlandı' Kazanıldı seçilmeden de Yeni lead'den çıkarır", async () => {
    const lead = await newLead();
    unwrap(await sp.logContact.execute({ leadId: lead.id, actor: REP, type: "call", outcome: "agreed" }));
    expect(h.uow.state.leads[0]?.currentStage).toBe("CONTACTED");
  });

  it("iletişim kaydı olan lead Yeni lead'e dönmez: ne aşama geri almasıyla ne yönetici geri çekmesiyle", async () => {
    const lead = await newLead();
    const r = unwrap(
      await sp.logContact.execute({ leadId: lead.id, actor: REP, type: "call", outcome: "awaiting_reply" }),
    );
    expect(errCode(await sp.undoStageChange.execute({ leadId: lead.id, actor: REP }))).toBe("stage.contacted_not_new");
    expect(errCode(await sp.changeLeadStage.execute({ leadId: lead.id, target: "NEW", actor: ADMIN }))).toBe(
      "stage.contacted_not_new",
    );
    const detail = unwrap(await sp.queries.get(lead.id, ADMIN));
    expect(detail.rollbackTargets).toEqual([]);
    expect(detail.undo).toMatchObject({ available: true, contactLogId: r.logId });
    unwrap(await sp.undoLogContact.execute({ logId: r.logId, actor: REP }));
    expect(h.uow.state.leads[0]?.currentStage).toBe("NEW");
  });
});

describe("UndoLogContact", () => {
  it("süre: satışçıya 10 dk sonra contact.undo_expired; başkası admin_only; admin serbest, aşama penceresi dışında", async () => {
    const lead = await newLead();
    const r = unwrap(
      await sp.logContact.execute({
        leadId: lead.id,
        actor: REP,
        type: "call",
        outcome: "awaiting_reply",
        stage: { target: "CONTACTED" },
      }),
    );
    expect(errCode(await sp.undoLogContact.execute({ logId: r.logId, actor: REP2 }))).toBe("admin_only");
    h.clock.advance(11 * MINUTE);
    expect(errCode(await sp.undoLogContact.execute({ logId: r.logId, actor: REP }))).toBe("contact.undo_expired");
    expect(unwrap(await sp.undoLogContact.execute({ logId: r.logId, actor: ADMIN }))).toEqual({
      undone: true,
      stageUndone: false,
    });
    expect(h.uow.state.leads[0]?.currentStage).toBe("CONTACTED");
    expect(h.uow.state.activities.filter((a) => a.doneAt !== null)).toHaveLength(0);
    expect(errCode(await sp.undoLogContact.execute({ logId: r.logId, actor: ADMIN }))).toBe("not_found");
  });

  it("aşama sonradan değiştiyse undo.stale: aşama kalır, temas yine geri alınır", async () => {
    const lead = await newLead();
    const r = unwrap(
      await sp.logContact.execute({
        leadId: lead.id,
        actor: REP,
        type: "call",
        outcome: "awaiting_reply",
        stage: { target: "CONTACTED" },
      }),
    );
    unwrap(
      await sp.changeLeadStage.execute({ leadId: lead.id, target: "LOST", actor: REP, lostReasonCode: "competitor" }),
    );
    expect(unwrap(await sp.undoLogContact.execute({ logId: r.logId, actor: REP })).stageUndone).toBe(false);
    expect(h.uow.state.leads[0]?.currentStage).toBe("LOST");
    expect(h.uow.state.contactLogs).toHaveLength(0);
  });

  it("önceki kaydın takibi sonra başka kayıtla tamamlandıysa ilk kaydı geri almak onu silmez", async () => {
    const lead = await newLead();
    const first = unwrap(
      await sp.logContact.execute({
        leadId: lead.id,
        actor: REP,
        type: "call",
        outcome: "awaiting_reply",
        next: { type: "call", dueAt: new Date("2026-03-01T12:00:00Z") },
      }),
    );
    const second = unwrap(
      await sp.logContact.execute({
        leadId: lead.id,
        actor: REP,
        activityId: first.next!.id,
        type: "call",
        outcome: "reply_received",
      }),
    );
    unwrap(await sp.undoLogContact.execute({ logId: first.logId, actor: REP }));
    const kept = h.uow.state.activities.find((a) => a.id === first.next!.id);
    expect(kept).toMatchObject({ logId: second.logId, nextOfLogId: null });
    expect(kept?.doneAt).not.toBeNull();
    expect(h.uow.state.activities).toHaveLength(1);
  });

  it("aşama geri alma (pano 'Geri al') eskiden açılmış ve temasla tamamlanmış teklif takibini korur", async () => {
    const lead = await newLead();
    unwrap(await sp.changeLeadStage.execute({ leadId: lead.id, target: "CONTACTED", actor: REP }));
    const moved = unwrap(await sp.changeLeadStage.execute({ leadId: lead.id, target: "PROPOSAL", actor: REP }));
    // Kural 2 kalktı (2026-12-01); eski sürümün aynı changeId ile açtığı takip işi.
    const at = h.clock.now();
    h.uow.state.activities.push({
      id: "legacy-follow-up",
      leadId: lead.id,
      type: "call",
      subject: "Teklif takibi",
      dueAt: at,
      doneAt: null,
      notes: "",
      autoCreated: true,
      createdByChangeId: moved.changeId,
      createdByUserId: REP.userId,
      legacyId: null,
      ...NO_CONTACT_FIELDS,
      createdAt: at,
      updatedAt: at,
    });
    unwrap(
      await sp.logContact.execute({
        leadId: lead.id,
        actor: REP,
        activityId: "legacy-follow-up",
        type: "call",
        outcome: "follow_up",
      }),
    );
    unwrap(await sp.undoStageChange.execute({ leadId: lead.id, actor: REP }));
    expect(h.uow.state.activities.find((a) => a.id === "legacy-follow-up")?.doneAt).not.toBeNull();
  });
});

describe("Aktivite kuralları, durum ve uyarılar", () => {
  it("log'lu satırı yeniden açma contact.reopen_logged; tamamlanmış silme yalnız admin, log'lu satır kayıtla silinir", async () => {
    const lead = await newLead();
    const r = unwrap(await sp.logContact.execute({ leadId: lead.id, actor: REP, type: "call", outcome: "follow_up" }));
    expect(errCode(await sp.setActivityDone.execute({ activityId: r.activity.id, done: false, actor: ADMIN }))).toBe(
      "contact.reopen_logged",
    );
    expect(errCode(await sp.deleteActivity.execute({ activityId: r.activity.id, actor: REP }))).toBe("admin_only");
    // 2026-11-25: kayda bağlı satır tek başına silinmez (yarım silme olurdu); DeleteContactLog kullanılır.
    expect(errCode(await sp.deleteActivity.execute({ activityId: r.activity.id, actor: ADMIN }))).toBe(
      "contact.delete_logged",
    );
    expect(h.uow.state.activities.some((a) => a.id === r.activity.id)).toBe(true);
    const imported = h.uow.state.activities.find((a) => a.id === r.activity.id)!;
    imported.logId = null; // aktarılmış (kayıtsız) temas gibi
    expect((await sp.deleteActivity.execute({ activityId: r.activity.id, actor: ADMIN })).ok).toBe(true);
  });

  it("SetCustomerStatus: sahip, havuz + atama, diğer satışçı reddi, admin", async () => {
    const own = await newLead();
    expect(
      unwrap(await sp.setCustomerStatus.execute({ leadId: own.id, status: "interested", actor: REP })),
    ).toMatchObject({ customerStatus: "interested" });
    expect(errCode(await sp.setCustomerStatus.execute({ leadId: own.id, status: "buyer_ready", actor: REP2 }))).toBe(
      "lead.forbidden",
    );
    expect(errCode(await sp.setCustomerStatus.execute({ leadId: own.id, status: "x", actor: REP }))).toBe(
      "lead.customer_status",
    );
    const pool = await newLead(ADMIN, { assignedUserId: null, email: "havuz@example.com" });
    const set = unwrap(await sp.setCustomerStatus.execute({ leadId: pool.id, status: "project_phase", actor: REP2 }));
    expect(set).toMatchObject({ customerStatus: "project_phase", assignedUserId: "rep-2" });
    expect(
      unwrap(await sp.setCustomerStatus.execute({ leadId: own.id, status: null, actor: ADMIN })).customerStatus,
    ).toBeNull();
  });

  it("SetCustomerStatus + pano kuralı: İlgili Üzerinde çalışılıyor'a taşır; temas yoksa kanal ister; geri al", async () => {
    const lead = await newLead();
    // Temas kaydı yok: aşama kapısı kanal ister, durum da yazılmaz.
    const noContact = await sp.setCustomerStatus.execute({
      leadId: lead.id,
      status: "interested",
      actor: REP,
      applyStageRule: true,
    });
    expect(errCode(noContact)).toBe("stage.contact_required");
    expect(h.uow.state.leads[0]).toMatchObject({ currentStage: "NEW", customerStatus: null });

    const moved = unwrap(
      await sp.setCustomerStatus.execute({
        leadId: lead.id,
        status: "interested",
        actor: REP,
        applyStageRule: true,
        contact: { type: "call" },
      }),
    );
    expect(moved).toMatchObject({ customerStatus: "interested", currentStage: "QUALIFIED" });
    expect(moved.stageChange).toMatchObject({ from: "NEW", to: "QUALIFIED" });
    expect(h.uow.state.events.map((e) => [e.stageCode, e.origin])).toEqual([
      ["NEW", "system"],
      ["CONTACTED", "auto_fill"],
      ["QUALIFIED", "manual"],
    ]);
    // Aşama kapısının teması aynı değişiklikle yazıldı.
    expect(h.uow.state.activities.filter((a) => a.doneAt !== null)).toHaveLength(1);

    // Durum değişse de aşama geri gitmez; aynı durum yeniden seçilince bir şey olmaz.
    const again = unwrap(
      await sp.setCustomerStatus.execute({ leadId: lead.id, status: "buyer_ready", actor: REP, applyStageRule: true }),
    );
    expect(again).toMatchObject({ currentStage: "QUALIFIED", stageChange: null });
  });

  it("SetCustomerStatus İlgisiz: Kazanıldı'ya dokunmaz; Kaybedildi'den İlgili'ye dönünce aşama kalır", async () => {
    const won = await newLead();
    unwrap(
      await sp.changeLeadStage.execute({
        leadId: won.id,
        target: "WON",
        actor: ADMIN,
        value: { amount: 100, currency: "EUR" },
      }),
    );
    expect(
      unwrap(await sp.setCustomerStatus.execute({ leadId: won.id, status: "not_interested", actor: ADMIN })),
    ).toMatchObject({ currentStage: "WON", customerStatus: "not_interested", stageChange: null });

    const lead = await newLead(REP, { email: "kayip@example.com" });
    const set = (status: string, lost?: { reasonCode: string; note: string }) =>
      sp.setCustomerStatus.execute({
        leadId: lead.id,
        status,
        actor: REP,
        applyStageRule: true,
        ...(lost ? { lost } : {}),
      });
    unwrap(await set("not_interested", { reasonCode: "competitor", note: "Rakibi seçti" }));
    expect(unwrap(await set("interested"))).toMatchObject({ currentStage: "LOST", customerStatus: "interested" });
  });

  it("SetCustomerStatus Excel'den İlgisiz: sabit neden ve notla Kaybedildi; reklam kuyruğuna satır yazılmaz", async () => {
    const lead = await newLead();
    const queued = h.uow.state.outbox.length;
    const r = unwrap(
      await sp.setCustomerStatus.execute({ leadId: lead.id, status: "not_interested", actor: ADMIN, fromExcel: true }),
    );
    expect(r).toMatchObject({ currentStage: "LOST", customerStatus: "not_interested" });
    expect(h.uow.state.events.find((e) => e.stageCode === "LOST")).toMatchObject({
      lostReasonCode: "not_interested",
      lostNote: "Excel'de İlgisiz işaretli.",
    });
    expect(h.uow.state.outbox).toHaveLength(queued);
  });

  it("SetCustomerStatus kuralsız (içe aktarma, Excel eşitlemesi): durum aşama üretmez (D10)", async () => {
    const lead = await newLead();
    const r = unwrap(await sp.setCustomerStatus.execute({ leadId: lead.id, status: "buyer_ready", actor: REP }));
    expect(r).toMatchObject({ customerStatus: "buyer_ready", currentStage: "NEW", stageChange: null });
    expect(h.uow.state.events).toHaveLength(1);
  });

  it("SetCustomerStatus + pano kuralı: İletişim kuruldu'dan geçer, geri alınca aşama İletişim kuruldu'ya döner", async () => {
    const lead = await newLead();
    unwrap(await sp.logContact.execute({ leadId: lead.id, actor: REP, type: "whatsapp", outcome: "awaiting_reply" }));
    h.clock.advance(11 * MINUTE);
    const r = unwrap(
      await sp.setCustomerStatus.execute({
        leadId: lead.id,
        status: "collecting_prices",
        actor: REP,
        applyStageRule: true,
      }),
    );
    expect(r.stageChange).toMatchObject({ from: "CONTACTED", to: "QUALIFIED" });
    unwrap(await sp.undoStageChange.execute({ leadId: lead.id, actor: REP, changeId: r.stageChange!.changeId }));
    expect(h.uow.state.leads[0]?.currentStage).toBe("CONTACTED");
  });

  it("CheckWarning yalnız admin, bilinmeyen kod reddi, idempotent", async () => {
    const lead = await newLead();
    expect(
      errCode(await sp.checkWarning.execute({ leadId: lead.id, code: "phone_invalid", checked: true, actor: REP })),
    ).toBe("admin_only");
    expect(errCode(await sp.checkWarning.execute({ leadId: lead.id, code: "x", checked: true, actor: ADMIN }))).toBe(
      "warning.code",
    );
    unwrap(await sp.checkWarning.execute({ leadId: lead.id, code: "phone_invalid", checked: true, actor: ADMIN }));
    unwrap(await sp.checkWarning.execute({ leadId: lead.id, code: "phone_invalid", checked: true, actor: ADMIN }));
    expect(h.uow.state.leads[0]?.checkedWarnings).toEqual(["phone_invalid"]);
    unwrap(await sp.checkWarning.execute({ leadId: lead.id, code: "phone_invalid", checked: false, actor: ADMIN }));
    expect(h.uow.state.leads[0]?.checkedWarnings).toEqual([]);
  });

  it("ContactForm: varsayılan tür, tamamlanacak plan, (tür × sonuç) varsayılanları, havuzda atama bilgisi", async () => {
    const lead = await newLead(ADMIN, { assignedUserId: null });
    const plan = unwrap(
      await sp.addActivity.execute({
        leadId: lead.id,
        type: "email",
        dueAt: new Date("2026-03-01T08:00:00Z"),
        actor: ADMIN,
      }),
    );
    const f = unwrap(await sp.contactForm.get(lead.id, REP));
    expect(f.completableId).toBe(plan.id);
    expect(f.defaultType).toBe("email");
    expect(f.assignsOnSave).toBe(true);
    expect(f.channels).toEqual(["call", "whatsapp", "email", "meeting", "other"]);
    expect(f.defaults.call?.reply_received.stage).toEqual({ target: "QUALIFIED", mode: "fixed" });
    expect(f.defaults.call?.awaiting_reply.stage).toEqual({ target: "CONTACTED", mode: "fixed" });
    expect(f.defaults.email?.proposal_sent).toEqual({ stage: { target: "PROPOSAL", mode: "fixed" }, next: null });
    // 2026-12-01: hiçbir sonuçta takip önerilmez.
    expect(f.defaults.whatsapp?.awaiting_reply.next).toBeNull();
    expect(f.defaults.meeting?.negative.next).toBeNull();
  });

  it("ContactForm: her kanal kendi vadesi gelmiş planını seçer; yoksa vadesi gelen başka plana düşer", async () => {
    const lead = await newLead(ADMIN);
    const add = async (type: "call" | "whatsapp") =>
      unwrap(
        await sp.addActivity.execute({ leadId: lead.id, type, dueAt: new Date("2026-03-01T08:00:00Z"), actor: ADMIN }),
      );
    const call = await add("call");
    const wa = await add("whatsapp");
    const f = unwrap(await sp.contactForm.get(lead.id, ADMIN));
    expect(f.completableByType.call).toBe(call.id);
    expect(f.completableByType.whatsapp).toBe(wa.id);
    expect([call.id, wa.id]).toContain(f.completableByType.email);
  });

  it("ContactForm: 'Teklif gönderimi' kanalı yalnız kendi planına bağlanır, vadesi gelmemiş olsa da", async () => {
    const lead = await newLead(ADMIN);
    const plan = unwrap(
      await sp.addActivity.execute({
        leadId: lead.id,
        type: "proposal_sent",
        dueAt: new Date("2099-01-01T08:00:00Z"),
        actor: ADMIN,
      }),
    );
    const f = unwrap(await sp.contactForm.get(lead.id, ADMIN));
    expect(f.channels).toContain("proposal_sent");
    expect(f.completableByType.proposal_sent).toBe(plan.id);
    expect(f.completableByType.call).toBeNull();
  });
});
