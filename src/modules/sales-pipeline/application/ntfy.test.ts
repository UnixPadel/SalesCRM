import { beforeEach, describe, expect, it } from "vitest";
import { FixedClock, silentLogger } from "../../shared/kernel";
import type { Notification, PushSender } from "./notifications";
import {
  InMemoryNtfyChannelStore,
  NTFY_PRIORITY,
  NtfyChannels,
  NtfySender,
  RecordingNtfyTransport,
  SequentialTopicGenerator,
  combinePushSenders,
  isNtfyTopic,
  ntfyText,
} from "./ntfy";

/** 2026-12-01: telefonda sesli acil uyarı (ntfy). */
const NOW = new Date("2026-12-01T09:00:00Z"); // İstanbul 12:00
const BASE = "https://crm.example.com";

let clock: FixedClock;
let store: InMemoryNtfyChannelStore;
let transport: RecordingNtfyTransport;
let sender: NtfySender;
let channels: NtfyChannels;
let inactive: Set<string>;

const build = (dailyLimit = 200) =>
  new NtfySender({
    store,
    transport,
    clock,
    logger: silentLogger,
    publicBaseUrl: BASE,
    dailyLimit,
    inactiveUserIds: async () => inactive,
  });

const note = (over: Partial<Notification> = {}): Notification => ({
  id: "n1",
  userId: "12",
  type: "lead_assigned",
  leadId: "lead-9",
  title: "Yeni lead: Sara Khalil",
  body: JSON.stringify({ leadName: "Sara Khalil", company: "Khalil Padel", country: "SA", source: "meta_form" }),
  createdAt: NOW,
  readAt: null,
  ...over,
});

beforeEach(() => {
  clock = new FixedClock(NOW);
  store = new InMemoryNtfyChannelStore();
  transport = new RecordingNtfyTransport();
  inactive = new Set();
  sender = build();
  channels = new NtfyChannels({
    store,
    topics: new SequentialTopicGenerator(),
    clock,
    baseUrl: "https://ntfy.sh",
    sender,
  });
});

describe("kullanıcının kanalı", () => {
  it("açılır, abone bağlantısı verir; yeniden açmak adı değiştirmez; yenilemek değiştirir; kapatmak siler", async () => {
    expect(await channels.status({ userId: "12" })).toEqual({
      enabled: true,
      active: false,
      topic: null,
      subscribeUrl: null,
      server: "ntfy.sh",
    });
    const on = await channels.enable({ userId: "12" }, "en");
    expect(on.ok && on.value).toMatchObject({
      active: true,
      topic: "unx-00000000000000000001",
      subscribeUrl: "ntfy://ntfy.sh/unx-00000000000000000001?display=Unixpadel+CRM",
    });
    expect(store.rows[0]).toMatchObject({ userId: "12", lang: "en" });

    const again = await channels.enable({ userId: "12" }, "tr");
    expect(again.ok && again.value.topic).toBe("unx-00000000000000000001");
    expect(store.rows[0]?.lang).toBe("tr");

    const regen = await channels.regenerate({ userId: "12" }, "tr");
    expect(regen.ok && regen.value.topic).toBe("unx-00000000000000000002");

    // Başkasının kanalı ayrı; birinin işlemi diğerine dokunmaz.
    await channels.enable({ userId: "13" }, "ar");
    expect((await channels.status({ userId: "13" })).topic).toBe("unx-00000000000000000003");
    expect((await channels.disable({ userId: "12" })).active).toBe(false);
    expect(store.rows.map((r) => r.userId)).toEqual(["13"]);
  });

  it("kapalı kanalı yenilemek ve denemek hata verir; sunucuda kapalıysa her şey kapalı; http sunucuda secure=false", async () => {
    const regen = await channels.regenerate({ userId: "12" }, "tr");
    expect(!regen.ok && regen.error.code).toBe("ntfy.not_active");
    const test = await channels.test({ userId: "12" });
    expect(!test.ok && test.error.code).toBe("ntfy.not_active");

    const off = new NtfyChannels({ store, topics: new SequentialTopicGenerator(), clock, baseUrl: "", sender: null });
    expect((await off.status({ userId: "12" })).enabled).toBe(false);
    const r = await off.enable({ userId: "12" }, "tr");
    expect(!r.ok && r.error.code).toBe("ntfy.disabled");

    const local = new NtfyChannels({
      store,
      topics: new SequentialTopicGenerator(),
      clock,
      baseUrl: "http://ntfy.local:8080",
      sender,
    });
    const on = await local.enable({ userId: "12" }, "tr");
    expect(on.ok && on.value.subscribeUrl).toBe(
      "ntfy://ntfy.local:8080/unx-00000000000000000001?display=Unixpadel+CRM&secure=false",
    );
  });

  it("kanal adı biçimi", () => {
    expect(isNtfyTopic("unx-abcdefghij0123456789")).toBe(true);
    expect(isNtfyTopic("unx-ABC")).toBe(false);
    expect(isNtfyTopic("başka")).toBe(false);
  });
});

describe("gönderim", () => {
  beforeEach(async () => {
    await channels.enable({ userId: "12" }, "tr");
  });

  it("yalnız acil türler, yalnız sahibinin kanalına, en yüksek öncelikle; müşteri bilgisi yok", async () => {
    await sender.send(note());
    await sender.send(note({ type: "activity_due" }));
    await sender.send(note({ userId: "13" })); // kanalı yok
    expect(transport.sent).toHaveLength(1);
    const m = transport.sent[0]!;
    expect(m).toEqual({
      topic: "unx-00000000000000000001",
      title: "Unixpadel CRM · Acil",
      message: "Size yeni bir lead atandı. Açmak için dokunun.",
      priority: NTFY_PRIORITY,
      click: `${BASE}/#/lead/lead-9`,
      tags: ["rotating_light"],
    });
    expect(JSON.stringify(m)).not.toMatch(/Sara|Khalil|SA"/);
  });

  it("metinler: zincir saat/gün, temaslı/temassız, yönetici; kullanıcının dilinde", async () => {
    const body = (b: Record<string, unknown>) => JSON.stringify({ leadName: "Sara", ...b });
    expect(ntfyText({ type: "lead_no_reply", body: body({ hours: 2, unit: "h", contacted: false }) }, "tr")).toBe(
      "Bir lead 2 saattir dönüşünüzü bekliyor. Açmak için dokunun.",
    );
    expect(ntfyText({ type: "lead_no_reply", body: body({ hours: 3, unit: "d", contacted: true }) }, "en")).toBe(
      "A lead has not replied for 3 days, try again. Tap to open.",
    );
    expect(ntfyText({ type: "lead_lost_followup", body: body({ hours: 7, unit: "d" }) }, "tr")).toBe(
      "7 gün önce kaybedilen bir lead'le yeniden iletişime geçin. Açmak için dokunun.",
    );
    expect(ntfyText({ type: "lead_untouched_manager", body: body({ hours: 25 }) }, "tr")).toBe(
      "Bir lead'e 25 saattir hiç temas edilmedi. Açmak için dokunun.",
    );
    await channels.enable({ userId: "12" }, "ar");
    await sender.send(note({ type: "lead_no_reply", body: body({ hours: 4, unit: "h", contacted: false }) }));
    expect(transport.sent[0]).toMatchObject({ title: "Unixpadel CRM · عاجل" });
    expect(transport.sent[0]!.message).toContain("4");
  });

  it("özet: acil olmayanlar düşer; tek acil kendisi, birden fazlası tek mesaj", async () => {
    await sender.sendSummary("12", [note({ type: "activity_due" }), note({ type: "pool_lead" })]);
    expect(transport.sent).toHaveLength(0);
    await sender.sendSummary("12", [note({ type: "activity_due" }), note({ id: "n2" })]);
    expect(transport.sent.map((m) => m.message)).toEqual(["Size yeni bir lead atandı. Açmak için dokunun."]);
    await sender.sendSummary("12", [
      note(),
      note({ id: "n2", type: "lead_no_reply", body: JSON.stringify({ hours: 2, unit: "h" }) }),
    ]);
    expect(transport.sent[1]).toMatchObject({
      message: "2 acil hatırlatmanız var. CRM'i açmak için dokunun.",
      click: `${BASE}/`,
    });
  });

  it("pasif kullanıcıya gitmez; ntfy hatası yutulur; CRM adresi yoksa bağlantı verilmez", async () => {
    inactive.add("12");
    await sender.send(note());
    expect(transport.sent).toHaveLength(0);
    inactive.clear();

    transport.failWith = new Error("ntfy 500");
    await expect(sender.send(note())).resolves.toBeUndefined();
    transport.failWith = null;

    const noBase = new NtfySender({ store, transport, clock, logger: silentLogger, publicBaseUrl: "", dailyLimit: 0 });
    await noBase.send(note());
    expect(transport.sent[0]!.click).toBeUndefined();
  });

  it("günlük tavan: dolunca o gün gönderilmez, deneme 'limit' döner; ertesi gün sıfırlanır", async () => {
    sender = build(2);
    channels = new NtfyChannels({
      store,
      topics: new SequentialTopicGenerator(),
      clock,
      baseUrl: "https://ntfy.sh",
      sender,
    });
    expect((await channels.test({ userId: "12" })).ok).toBe(true);
    await sender.send(note());
    await sender.send(note({ id: "n3" }));
    expect(transport.sent).toHaveLength(2);
    const limited = await channels.test({ userId: "12" });
    expect(!limited.ok && limited.error.code).toBe("ntfy.limit");
    expect(transport.sent[0]!.message).toBe("Deneme bildirimi: telefonunuz CRM'in acil uyarılarını alıyor.");

    clock.advance(24 * 3_600_000);
    await sender.send(note({ id: "n4" }));
    expect(transport.sent).toHaveLength(3);
  });

  it("deneme: ntfy hata verirse 'send_failed'", async () => {
    transport.failWith = new Error("ntfy 429");
    const r = await channels.test({ userId: "12" });
    expect(!r.ok && r.error.code).toBe("ntfy.send_failed");
  });
});

describe("kanalları birleştirme", () => {
  class Rec implements PushSender {
    calls: string[] = [];
    constructor(private readonly fail = false) {}
    async send(n: Notification) {
      this.calls.push(`send:${n.id}`);
      if (this.fail) throw new Error("x");
    }
    async sendSummary(userId: string) {
      this.calls.push(`summary:${userId}`);
    }
  }

  it("hiç kanal yoksa null, tekse kendisi; biri hata verse de diğeri gönderir, hata sonda fırlar", async () => {
    expect(combinePushSenders(null, undefined)).toBeNull();
    const a = new Rec(true);
    const b = new Rec();
    expect(combinePushSenders(null, b)).toBe(b);
    const both = combinePushSenders(a, b)!;
    await expect(both.send(note())).rejects.toThrow("x");
    expect(b.calls).toEqual(["send:n1"]);
    await both.sendSummary("12", []);
    expect(a.calls.at(-1)).toBe("summary:12");
  });
});
