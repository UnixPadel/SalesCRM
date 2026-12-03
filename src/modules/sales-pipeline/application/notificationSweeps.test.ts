import { beforeEach, describe, expect, it } from "vitest";
import { FixedClock, loadConfig, SequentialIdGenerator, silentLogger } from "../../shared/kernel";
import { RESUBMIT_SUBJECT } from "./createLead";
import { InMemoryNotificationStore, NotificationDelivery, type Notification, type PushSender } from "./notifications";
import {
  InMemoryRuleStarts,
  InMemorySweepSource,
  NotificationSweeps,
  parseQuietHours,
  LOST_FOLLOW_UP_STEPS_HOURS,
  NO_REPLY_STEPS_HOURS,
  type DueActivityRow,
  type LostLeadRow,
  type NoReplyLeadRow,
  type NotificationSweepsDeps,
  type PoolLeadRow,
  type UntouchedLeadRow,
} from "./notificationSweeps";

/** 2026-11-23: zamanlı bildirimler (iş vadesi, bekleyen sıcak lead). */
const NOW = new Date("2026-11-23T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

let clock: FixedClock;
let store: InMemoryNotificationStore;
let source: InMemorySweepSource;
let sweeps: NotificationSweeps;
let managers: string[];

const activity = (over: Partial<DueActivityRow> = {}): DueActivityRow => ({
  activityId: "a1",
  activityType: "call",
  subject: "Teklif araması",
  dueAt: hoursAgo(1),
  autoCreated: false,
  leadId: "l1",
  userId: "12",
  leadName: "Omar Al Farsi",
  company: "Farsi Sports",
  country: "AE",
  ...over,
});

beforeEach(() => {
  clock = new FixedClock(NOW);
  store = new InMemoryNotificationStore();
  source = new InMemorySweepSource();
  managers = ["admin", "7"];
  sweeps = new NotificationSweeps({
    source,
    delivery: new NotificationDelivery({ notifications: store, logger: silentLogger }),
    managers: async () => managers,
    clock,
    ids: new SequentialIdGenerator(),
    logger: silentLogger,
  });
});

const sent = () => store.rows.map((r) => `${r.userId}:${r.type}`);

describe("iş vadesi", () => {
  it("saati gelen iş bir kez bildirilir; 24 saat sonra bir kez de 'gecikti'; ertelenince yeniden", async () => {
    source.activities = [activity()];
    expect(await sweeps.run()).toBe(1);
    expect(await sweeps.run()).toBe(0);
    expect(sent()).toEqual(["12:activity_due"]);
    expect(JSON.parse(store.rows[0]!.body)).toMatchObject({ leadName: "Omar Al Farsi", subject: "Teklif araması" });

    clock.advance(24 * 3_600_000);
    expect(await sweeps.run()).toBe(1);
    expect(await sweeps.run()).toBe(0);
    expect(sent()).toEqual(["12:activity_due", "12:activity_overdue"]);

    source.activities = [activity({ dueAt: new Date(clock.now().getTime() - 60_000) })];
    expect(await sweeps.run()).toBe(1);
    expect(sent().at(-1)).toBe("12:activity_due");
  });

  it("vadesi gelmemiş, çok eski ve 'formu tekrar doldurdu' işi için 'iş zamanı' gitmez", async () => {
    source.activities = [
      activity({ activityId: "future", dueAt: hoursAgo(-2) }),
      activity({ activityId: "old", dueAt: hoursAgo(100) }),
      activity({ activityId: "resubmit", autoCreated: true, subject: RESUBMIT_SUBJECT }),
    ];
    expect(await sweeps.run()).toBe(0);
    // Tekrar form işi yapılmadan 24 saat geçerse gecikme bildirimi yine gider.
    source.activities = source.activities.filter((a) => a.activityId === "resubmit");
    clock.advance(24 * 3_600_000);
    await sweeps.run();
    expect(sent()).toEqual(["12:activity_overdue"]);
  });
});

/** 2026-11-30: A1 (geciken görev → yönetici), A2 (ilk temas), A3 (havuz) ve kalabalık önleme. */
describe("genişletilmiş zamanlı bildirimler", () => {
  const H = 3_600_000;
  let starts: InMemoryRuleStarts;
  let push: RecordingPush;

  class RecordingPush implements PushSender {
    single: string[] = [];
    summaries: { userId: string; count: number }[] = [];
    async send(n: Notification) {
      this.single.push(`${n.userId}:${n.type}`);
    }
    async sendSummary(userId: string, items: readonly Notification[]) {
      this.summaries.push({ userId, count: items.length });
    }
  }

  const build = (over: Partial<NotificationSweepsDeps> = {}) =>
    new NotificationSweeps({
      source,
      delivery: new NotificationDelivery({ notifications: store, push, logger: silentLogger }),
      managers: async () => managers,
      clock,
      ids: new SequentialIdGenerator(),
      logger: silentLogger,
      overdueManagerHours: 48,
      untouchedManagerHours: 24,
      poolLeads: true,
      starts,
      ...over,
    });

  const untouched = (over: Partial<UntouchedLeadRow> = {}): UntouchedLeadRow => ({
    leadId: "u1",
    userId: "12",
    leadName: "Lina Haddad",
    company: "Haddad Club",
    country: "JO",
    createdAt: new Date(NOW.getTime() + H),
    ...over,
  });

  const pool = (over: Partial<PoolLeadRow> = {}): PoolLeadRow => ({
    leadId: "p1",
    leadName: "Karim Nasser",
    company: "",
    country: "QA",
    source: "meta_form",
    createdAt: new Date(NOW.getTime() + 60_000),
    ...over,
  });

  beforeEach(() => {
    starts = new InMemoryRuleStarts();
    push = new RecordingPush();
    sweeps = build();
  });

  it("A1: görev 48 saattir yapılmadıysa yöneticilere bir kez; ertelenince süre yeniden başlar", async () => {
    source.activities = [activity({ dueAt: hoursAgo(1) })];
    await sweeps.run(); // kural başlangıcı: NOW
    clock.advance(24 * H);
    await sweeps.run();
    clock.advance(24 * H); // vade + 49 saat
    await sweeps.run();
    expect(await sweeps.run()).toBe(0);
    expect(sent()).toEqual([
      "12:activity_due",
      "12:activity_overdue",
      "admin:activity_overdue_manager",
      "7:activity_overdue_manager",
    ]);
    expect(JSON.parse(store.rows[2]!.body)).toMatchObject({ ownerId: "12", hours: 49, subject: "Teklif araması" });

    // Ertelendi: yeni vade, 48 saat sonra yeniden (yöneticinin bu lead için 24 saatlik sessizliği de bitmiş olmalı).
    const due = new Date(clock.now().getTime() + H);
    source.activities = [activity({ dueAt: due })];
    clock.set(new Date(due.getTime() + 49 * H));
    await sweeps.run();
    expect(sent().filter((s) => s.endsWith("activity_overdue_manager"))).toHaveLength(4);
  });

  it("A1: sahibi yöneticiyse yönetici uyarısı kendine gitmez; kural başlamadan önce eşiği aşan görev bildirilmez", async () => {
    source.activities = [activity({ activityId: "mine", userId: "7", dueAt: hoursAgo(1) })];
    await sweeps.run();
    clock.advance(48 * H);
    await sweeps.run();
    expect(sent().filter((s) => s.endsWith("_manager"))).toEqual(["admin:activity_overdue_manager"]);

    store.rows = [];
    starts = new InMemoryRuleStarts();
    sweeps = build();
    source.activities = [activity({ activityId: "old", dueAt: new Date(clock.now().getTime() - 50 * H) })];
    await sweeps.run();
    expect(sent().filter((s) => s.endsWith("_manager"))).toEqual([]);
  });

  it("A2: hiç temas edilmeyen lead 24 saatte yöneticilere bir kez; satışçıya ayrı 'dokunulmadı' gitmez", async () => {
    source.untouched = [untouched()];
    await sweeps.run(); // başlangıç: NOW
    clock.advance(24 * H);
    expect(await sweeps.run()).toBe(0); // açılış NOW+1 s: 24 saat henüz dolmadı
    clock.advance(2 * H);
    await sweeps.run();
    expect(await sweeps.run()).toBe(0);
    expect(sent()).toEqual(["admin:lead_untouched_manager", "7:lead_untouched_manager"]);
    expect(JSON.parse(store.rows[0]!.body)).toMatchObject({ hours: 25, ownerId: "12" });
  });

  it("A2: 24. saati kural başlamadan önce dolan ya da 24 saatten uzun süre önce dolan lead bildirilmez", async () => {
    // Açılış NOW−20 s: eşik NOW+4 s, kural başladıktan sonra → bildirilir. NOW−30 s: eşik kural başlamadan önce.
    source.untouched = [
      untouched({ leadId: "late", createdAt: hoursAgo(20) }),
      untouched({ leadId: "before", createdAt: hoursAgo(30) }),
    ];
    await sweeps.run();
    clock.advance(5 * H);
    await sweeps.run();
    expect(store.rows.map((r) => r.leadId)).toEqual(["late", "late"]);

    // Sunucu uzun süre kapalı: eşiği 24 saatten önce dolmuş lead için uyarı yağmaz.
    store.rows = [];
    source.untouched = [untouched({ leadId: "stale", createdAt: new Date(clock.now().getTime() - 60 * H) })];
    await sweeps.run();
    expect(sent()).toEqual([]);
  });

  it("A3: canlı havuz lead'i yöneticilere bir kez; kural başlamadan önce gelen lead bildirilmez", async () => {
    source.pool = [pool(), pool({ leadId: "before", createdAt: hoursAgo(2) })];
    await sweeps.run();
    clock.advance(5 * 60_000);
    await sweeps.run();
    expect(await sweeps.run()).toBe(0);
    expect(sent()).toEqual(["admin:pool_lead", "7:pool_lead"]);
    expect(JSON.parse(store.rows[0]!.body)).toMatchObject({ leadName: "Karim Nasser", source: "meta_form" });
  });

  it("K2: yönetici aynı lead için 24 saatte tek uyarı alır (hiç temas yok + geciken görev)", async () => {
    await sweeps.run(); // kurallar başlar
    clock.advance(60 * H);
    source.untouched = [untouched({ leadId: "l1", createdAt: new Date(clock.now().getTime() - 25 * H) })];
    source.activities = [activity({ dueAt: new Date(clock.now().getTime() - 49 * H) })];
    await sweeps.run();
    const toAdmin = sent().filter((s) => s.startsWith("admin:"));
    expect(toAdmin).toEqual(["admin:activity_overdue_manager"]);
  });

  it("K4/K6: bir turda kişi başına tek push (birden fazlaysa özet); sessiz saatlerde push yok; K5 her turda çalışır", async () => {
    source.pool = [pool(), pool({ leadId: "p2", createdAt: new Date(NOW.getTime() + 2 * 60_000) })];
    source.activities = [activity({ dueAt: hoursAgo(1) })];
    await sweeps.run();
    clock.advance(5 * 60_000);
    await sweeps.run();
    expect(push.summaries).toEqual([
      { userId: "admin", count: 2 },
      { userId: "7", count: 2 },
    ]);
    expect(push.single).toEqual(["12:activity_due"]);
    expect(source.resolveCalls).toBe(2);

    // 23:00 İstanbul = 20:00 UTC
    push = new RecordingPush();
    clock.set(new Date("2026-11-24T20:00:00Z"));
    sweeps = build({ quietHours: parseQuietHours("21-08") });
    source.pool = [pool({ leadId: "night", createdAt: new Date(clock.now().getTime() - 60_000) })];
    starts.rules.set("pool_lead", NOW);
    await sweeps.run();
    expect(sent()).toContain("admin:pool_lead");
    expect(push.single).toEqual([]);
    expect(push.summaries).toEqual([]);
  });

  describe("dönüş zinciri (2026-12-01)", () => {
    const created = new Date(NOW.getTime() + 60_000);
    const noReply = (over: Partial<NoReplyLeadRow> = {}): NoReplyLeadRow => ({
      leadId: "n1",
      userId: "12",
      leadName: "Sara Khalil",
      company: "Khalil Padel",
      country: "SA",
      createdAt: created,
      lastContactAt: null,
      ...over,
    });
    const at = (h: number) => clock.set(new Date(created.getTime() + h * H + 60_000));
    const chain = () => store.rows.filter((r) => r.type === "lead_no_reply");
    const body = (i = 0) => JSON.parse(chain()[i]!.body) as Record<string, unknown>;

    beforeEach(async () => {
      sweeps = build({ noReplyHours: NO_REPLY_STEPS_HOURS });
      await sweeps.run(); // kural başlangıcı: NOW
    });

    it("2 s, 4 s, 3 gün…: her eşikte bir kez; yeni adım öncekini siler, kutuda tek satır kalır", async () => {
      source.noReply = [noReply()];
      at(1);
      expect(await sweeps.run()).toBe(0);
      at(2);
      expect(await sweeps.run()).toBe(1);
      expect(await sweeps.run()).toBe(0);
      expect(sent()).toEqual(["12:lead_no_reply"]);
      expect(body()).toMatchObject({ step: 2, hours: 2, unit: "h", contacted: false, leadName: "Sara Khalil" });

      at(4);
      await sweeps.run();
      expect(chain()).toHaveLength(1);
      expect(body()).toMatchObject({ step: 4, hours: 4, unit: "h" });

      at(72);
      await sweeps.run();
      expect(chain()).toHaveLength(1);
      expect(body()).toMatchObject({ step: 72, hours: 3, unit: "d" });
      // Silinen adım geri gelmez.
      expect(await sweeps.run()).toBe(0);

      for (const [h, days] of [
        [168, 7],
        [336, 14],
        [720, 30],
        [2160, 90],
        [4320, 180],
      ] as const) {
        at(h);
        expect(await sweeps.run()).toBe(1);
        expect(chain()).toHaveLength(1);
        expect(body()).toMatchObject({ step: h, hours: days, unit: "d" });
      }
      at(4320 + 24 * 30);
      expect(await sweeps.run()).toBe(0);
    });

    it("K3: adımdan önceki 2 saatte temas edildiyse adım atlanır; sonraki adım 'dönüş vermedi' der", async () => {
      source.noReply = [noReply({ lastContactAt: new Date(created.getTime() + 90 * 60_000) })];
      at(2);
      expect(await sweeps.run()).toBe(0);
      at(4);
      expect(await sweeps.run()).toBe(1);
      expect(body()).toMatchObject({ step: 4, contacted: true });

      // 3. günden 1 saat önce yeni temas: 3. gün adımı atlanır, 7. gün gelir.
      source.noReply = [noReply({ lastContactAt: new Date(created.getTime() + 71 * H) })];
      at(72);
      expect(await sweeps.run()).toBe(0);
      at(168);
      expect(await sweeps.run()).toBe(1);
      expect(body()).toMatchObject({ step: 168 });
    });

    it("K1: kural başlamadan önce geçilen eşik yazılmaz; sunucu kapalı kalınca yalnız güncel adım gider", async () => {
      source.noReply = [
        noReply({ leadId: "old", createdAt: hoursAgo(3) }),
        noReply({ leadId: "gap", createdAt: created }),
      ];
      clock.set(new Date(NOW.getTime() + 30 * 60_000));
      expect(await sweeps.run()).toBe(0); // "old" 2. saati NOW'dan önce geçti
      clock.set(new Date(hoursAgo(3).getTime() + 4 * H + 60_000));
      await sweeps.run();
      expect(chain().map((r) => r.dedupeKey)).toEqual(["lead_no_reply:old:4"]);

      store.rows = [];
      at(24 * 8); // gap: 2 s … 7 g arası hiç tur yok
      await sweeps.run();
      expect(chain().map((r) => r.dedupeKey)).toEqual(["lead_no_reply:old:168", "lead_no_reply:gap:168"]);
    });

    it("devredilen lead'de yeni sorumlu güncel adımı alır; zincir kapalıysa hiç bildirim yok", async () => {
      source.noReply = [noReply()];
      at(2);
      await sweeps.run();
      source.noReply = [noReply({ userId: "13" })];
      at(3);
      await sweeps.run();
      expect(sent()).toEqual(["12:lead_no_reply", "13:lead_no_reply"]);

      store.rows = [];
      sweeps = build({ noReplyHours: [] });
      at(4);
      await sweeps.run();
      expect(chain()).toEqual([]);
    });
  });

  describe("Kaybedildi zinciri (2026-12-03)", () => {
    const lostAt = new Date(NOW.getTime() + 60_000);
    const lost = (over: Partial<LostLeadRow> = {}): LostLeadRow => ({
      leadId: "k1",
      userId: "12",
      leadName: "Sara Khalil",
      company: "Khalil Padel",
      country: "SA",
      lostAt,
      lastContactAt: null,
      ...over,
    });
    const at = (h: number, from = lostAt) => clock.set(new Date(from.getTime() + h * H + 60_000));
    const chain = () => store.rows.filter((r) => r.type === "lead_lost_followup");
    const body = () => JSON.parse(chain()[0]!.body) as Record<string, unknown>;

    beforeEach(async () => {
      sweeps = build({ lostFollowUpHours: LOST_FOLLOW_UP_STEPS_HOURS });
      await sweeps.run(); // kural başlangıcı: NOW
    });

    it("ayardaki varsayılan günler zincirle aynıdır", () => {
      expect(loadConfig({}).notify.lostFollowUpHours).toEqual(LOST_FOLLOW_UP_STEPS_HOURS);
    });

    it("3, 7, 14, 30, 60 ve 90. günde sorumluya birer kez; 90 günden sonra biter", async () => {
      source.lost = [lost()];
      at(24);
      expect(await sweeps.run()).toBe(0);
      for (const days of [3, 7, 14, 30, 60, 90]) {
        at(days * 24);
        expect(await sweeps.run()).toBe(1);
        expect(await sweeps.run()).toBe(0);
        expect(chain()).toHaveLength(1);
        expect(chain()[0]!.userId).toBe("12");
        expect(body()).toMatchObject({ hours: days, unit: "d" });
      }
      for (const days of [92, 180, 365]) {
        at(days * 24);
        expect(await sweeps.run()).toBe(0);
      }
    });

    it("yeni temas edilen adım atlanır; yeniden kaybedilen lead'de zincir baştan başlar; eski kayıp için yağmaz", async () => {
      // "old" 3. günü kural başlamadan önce geçti: o adım yazılmaz, sıradaki adımdan (7. gün) katılır.
      source.lost = [lost({ leadId: "old", lostAt: hoursAgo(100) })];
      at(1);
      expect(await sweeps.run()).toBe(0);
      source.lost = [lost({ lastContactAt: new Date(lostAt.getTime() + 71 * H) })];
      at(72);
      expect(await sweeps.run()).toBe(0);
      source.lost = [lost()];
      at(168);
      expect(await sweeps.run()).toBe(1);
      expect(body()).toMatchObject({ hours: 7 });
      const again = new Date(lostAt.getTime() + 200 * H);
      source.lost = [lost({ lostAt: again })];
      at(72, again);
      expect(await sweeps.run()).toBe(1);
      expect(body()).toMatchObject({ hours: 3 });
    });
  });

  it("sessiz saat biçimi", () => {
    expect(parseQuietHours("21-08")).toEqual({ from: 21, to: 8 });
    expect(parseQuietHours(" 9 - 18 ")).toEqual({ from: 9, to: 18 });
    expect(parseQuietHours("")).toBeNull();
    expect(parseQuietHours("25-08")).toBeNull();
    expect(parseQuietHours("8-8")).toBeNull();
  });
});
