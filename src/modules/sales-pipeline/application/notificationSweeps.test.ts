import { beforeEach, describe, expect, it } from "vitest";
import { FixedClock, SequentialIdGenerator, silentLogger } from "../../shared/kernel";
import { RESUBMIT_SUBJECT } from "./createLead";
import { InMemoryNotificationStore, NotificationDelivery, type Notification, type PushSender } from "./notifications";
import {
  InMemoryRuleStarts,
  InMemorySweepSource,
  NotificationSweeps,
  parseQuietHours,
  type DueActivityRow,
  type IdleHotLeadRow,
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

const hot = (over: Partial<IdleHotLeadRow> = {}): IdleHotLeadRow => ({
  leadId: "l1",
  userId: "12",
  leadName: "Omar Al Farsi",
  company: "Farsi Sports",
  country: "AE",
  lastTouchAt: hoursAgo(30),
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
    hotRepHours: 24,
    hotManagerHours: 48,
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

describe("bekleyen sıcak lead", () => {
  it("24 saatte sorumlusuna, 48 saatte yöneticilere; aynı bekleme için bir kez; dokunulunca sayaç yeniden başlar", async () => {
    source.hot = [hot()];
    expect(await sweeps.run()).toBe(1);
    expect(sent()).toEqual(["12:hot_untouched"]);
    expect(JSON.parse(store.rows[0]!.body)).toMatchObject({ hours: 30 });

    clock.advance(20 * 3_600_000); // 50 saat
    expect(await sweeps.run()).toBe(2);
    expect(await sweeps.run()).toBe(0);
    expect(sent()).toEqual(["12:hot_untouched", "admin:hot_untouched_manager", "7:hot_untouched_manager"]);
    expect(JSON.parse(store.rows[1]!.body)).toMatchObject({ hours: 50, ownerId: "12" });

    source.hot = [hot({ lastTouchAt: new Date(clock.now().getTime() - 25 * 3_600_000) })];
    expect(await sweeps.run()).toBe(1);
    expect(sent().at(-1)).toBe("12:hot_untouched");
  });

  it("sahibi yöneticiyse ikinci bildirim kendine gitmez; 14 günden eski bekleme ve henüz dolmayan süre atlanır", async () => {
    source.hot = [
      hot({ leadId: "mine", userId: "admin", lastTouchAt: hoursAgo(60) }),
      hot({ leadId: "ancient", lastTouchAt: hoursAgo(24 * 20) }),
      hot({ leadId: "fresh", lastTouchAt: hoursAgo(3) }),
    ];
    await sweeps.run();
    expect(sent()).toEqual(["admin:hot_untouched", "7:hot_untouched_manager"]);
  });

  it("süre 0 ise o adım kapalıdır", async () => {
    sweeps = new NotificationSweeps({
      source,
      delivery: new NotificationDelivery({ notifications: store, logger: silentLogger }),
      managers: async () => managers,
      clock,
      ids: new SequentialIdGenerator(),
      logger: silentLogger,
      hotRepHours: 24,
      hotManagerHours: 0,
    });
    source.hot = [hot({ lastTouchAt: hoursAgo(60) })];
    await sweeps.run();
    expect(sent()).toEqual(["12:hot_untouched"]);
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
      hotRepHours: 24,
      hotManagerHours: 48,
      overdueManagerHours: 48,
      untouchedRepHours: 48,
      untouchedManagerHours: 72,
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

  it("A2: hiç temas edilmeyen lead için 48 saatte sorumlusuna, 72 saatte yöneticilere; eski lead için hiç", async () => {
    source.untouched = [untouched(), untouched({ leadId: "old", createdAt: hoursAgo(1) })];
    await sweeps.run(); // başlangıç: NOW; "old" bundan önce açıldı
    clock.advance(49 * H);
    await sweeps.run();
    expect(sent()).toEqual(["12:lead_untouched"]);
    expect(JSON.parse(store.rows[0]!.body)).toMatchObject({ hours: 48 });
    clock.advance(24 * H);
    await sweeps.run();
    expect(await sweeps.run()).toBe(0);
    expect(sent()).toEqual(["12:lead_untouched", "admin:lead_untouched_manager", "7:lead_untouched_manager"]);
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

  it("K2: yönetici aynı lead için 24 saatte tek uyarı alır (sıcak lead + geciken görev)", async () => {
    await sweeps.run(); // kurallar başlar
    clock.advance(60 * H);
    source.hot = [hot({ lastTouchAt: new Date(clock.now().getTime() - 50 * H) })];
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

  it("sessiz saat biçimi", () => {
    expect(parseQuietHours("21-08")).toEqual({ from: 21, to: 8 });
    expect(parseQuietHours(" 9 - 18 ")).toEqual({ from: 9, to: 18 });
    expect(parseQuietHours("")).toBeNull();
    expect(parseQuietHours("25-08")).toBeNull();
    expect(parseQuietHours("8-8")).toBeNull();
  });
});
