/**
 * Telefonda sesli acil uyarı (ntfy, 2026-12-01). Kullanıcı kendi ntfy kanalını açar ve telefonundaki ntfy uygulamasıyla
 * o kanala abone olur; acil bildirimler (yeni lead, dönüş zincirinin ilk adımları, yöneticinin 24 saat uyarısı) zil ve
 * Web Push'a ek olarak bu kanala en yüksek öncelikle gider. ntfy telefonda kendi bildirim kanalıyla çalar; kullanıcı o
 * kanala yüksek ses ve "Rahatsız Etmeyin'i geçersiz kıl" verebilir (Android).
 *
 * Kurallar:
 *   - Kişiye özel kanal: her kullanıcının rastgele, tahmin edilemeyen kanal adı vardır; mesaj yalnız bildirimin
 *     sahibinin kanalına gider. Ad yalnız sahibine gösterilir; sızarsa sahibi yeniler (eski kanal ölür).
 *   - Gizlilik: ntfy.sh üçüncü taraftır ve kanalın şifresi yoktur. Mesaja müşteri bilgisi (ad, firma, ülke, telefon,
 *     e-posta) konmaz; yalnız ne olduğunu söyleyen kısa bir cümle ve CRM bağlantısı (CRM girişi ister).
 *   - Yalnız acil türler (`NTFY_URGENT_TYPES`); bir turda kişiye birden fazlaysa tek mesaj.
 *   - ntfy tek uyarı kanalı değildir (ntfy.sh şartları): zil asıl kayıttır, Web Push sürer. ntfy hatası yutulur.
 *   - Günlük tavan: ntfy.sh ücretsiz kullanımda sunucu adresi başına günlük mesaj sınırı uygular; tavan dolunca o gün
 *     ntfy gönderimi durur ve loglanır.
 *   - Pasif kullanıcının kanalına gönderilmez.
 */
import { RuleError, err, ok, type Clock, type Logger, type Result } from "../../shared/kernel";
import { calendarDay, DEFAULT_TIME_ZONE } from "../domain";
import { isPushLang, type PushLang } from "./notificationText";
import { leadLink, type Notification, type NotificationType, type PushSender } from "./notifications";

/** Telefonu sesli çaldıracak kadar acil türler. */
export const NTFY_URGENT_TYPES: ReadonlySet<NotificationType> = new Set<NotificationType>([
  "lead_assigned",
  "lead_no_reply",
  "lead_lost_followup",
  "lead_untouched_manager",
]);

/** ntfy önceliği: 5 = en yüksek (Android'de ayrı bildirim kanalı, uzun titreşim, açılır pencere). */
export const NTFY_PRIORITY = 5;

export interface NtfyChannel {
  userId: string;
  /** Kanal adı: `unx-` + 20 küçük harf / rakam. Gizlidir (bilen dinleyebilir); loglanmaz. */
  topic: string;
  lang: PushLang;
  createdAt: Date;
  updatedAt: Date;
}

export interface NtfyChannelStore {
  get(userId: string): Promise<NtfyChannel | undefined>;
  /** Kişinin satırını yazar ya da değiştirir. */
  upsert(c: NtfyChannel): Promise<void>;
  remove(userId: string): Promise<void>;
}

export interface NtfyMessage {
  topic: string;
  title: string;
  message: string;
  priority: number;
  /** Dokununca açılacak adres; yoksa verilmez. */
  click?: string | undefined;
  tags: string[];
}

/** ntfy sunucusuna tek gönderim; hata fırlatır (çağıran loglar). */
export interface NtfyTransport {
  publish(m: NtfyMessage): Promise<void>;
}

/** Rastgele kanal adı üretici (altyapı güvenli rastgele sayı kullanır). */
export interface TopicGenerator {
  next(): string;
}

export const isNtfyTopic = (v: unknown): v is string => typeof v === "string" && /^unx-[a-z0-9]{20}$/.test(v);

/* ---------------- Metinler (müşteri bilgisi yok) ---------------- */

type NtfyText = {
  title: string;
  assigned: string;
  noReplyNone: { h: string; d: string };
  noReplyContacted: { h: string; d: string };
  lostFollowUp: string;
  untouchedManager: string;
  summary: string;
  test: string;
};

const TEXT: Record<PushLang, NtfyText> = {
  tr: {
    title: "Unixpadel CRM · Acil",
    assigned: "Size yeni bir lead atandı. Açmak için dokunun.",
    noReplyNone: {
      h: "Bir lead {n} saattir dönüşünüzü bekliyor. Açmak için dokunun.",
      d: "Bir lead {n} gündür dönüşünüzü bekliyor. Açmak için dokunun.",
    },
    noReplyContacted: {
      h: "Bir lead {n} saattir dönüş vermedi, tekrar deneyin. Açmak için dokunun.",
      d: "Bir lead {n} gündür dönüş vermedi, tekrar deneyin. Açmak için dokunun.",
    },
    lostFollowUp: "{n} gün önce kaybedilen bir lead'le yeniden iletişime geçin. Açmak için dokunun.",
    untouchedManager: "Bir lead'e {n} saattir hiç temas edilmedi. Açmak için dokunun.",
    summary: "{n} acil hatırlatmanız var. CRM'i açmak için dokunun.",
    test: "Deneme bildirimi: telefonunuz CRM'in acil uyarılarını alıyor.",
  },
  en: {
    title: "Unixpadel CRM · Urgent",
    assigned: "A new lead was assigned to you. Tap to open.",
    noReplyNone: {
      h: "A lead has been waiting for your response for {n} h. Tap to open.",
      d: "A lead has been waiting for your response for {n} days. Tap to open.",
    },
    noReplyContacted: {
      h: "A lead has not replied for {n} h, try again. Tap to open.",
      d: "A lead has not replied for {n} days, try again. Tap to open.",
    },
    lostFollowUp: "Contact a lead that was lost {n} days ago again. Tap to open.",
    untouchedManager: "No one has contacted a lead for {n} h. Tap to open.",
    summary: "You have {n} urgent reminders. Tap to open the CRM.",
    test: "Test notification: your phone receives the CRM's urgent alerts.",
  },
  ar: {
    title: "Unixpadel CRM · عاجل",
    assigned: "أُسند إليك عميل محتمل جديد. اضغط للفتح.",
    noReplyNone: {
      h: "عميل محتمل ينتظر ردك منذ {n} ساعة. اضغط للفتح.",
      d: "عميل محتمل ينتظر ردك منذ {n} يوم. اضغط للفتح.",
    },
    noReplyContacted: {
      h: "عميل محتمل لم يرد منذ {n} ساعة، حاول مرة أخرى. اضغط للفتح.",
      d: "عميل محتمل لم يرد منذ {n} يوم، حاول مرة أخرى. اضغط للفتح.",
    },
    lostFollowUp: "تواصل مرة أخرى مع عميل محتمل خُسر منذ {n} يوم. اضغط للفتح.",
    untouchedManager: "لم يتواصل أحد مع عميل محتمل منذ {n} ساعة. اضغط للفتح.",
    summary: "لديك {n} تذكيرات عاجلة. اضغط لفتح النظام.",
    test: "إشعار تجريبي: هاتفك يستقبل التنبيهات العاجلة من النظام.",
  },
  ru: {
    title: "Unixpadel CRM · Срочно",
    assigned: "Вам назначен новый лид. Нажмите, чтобы открыть.",
    noReplyNone: {
      h: "Лид ждёт вашего ответа {n} ч. Нажмите, чтобы открыть.",
      d: "Лид ждёт вашего ответа {n} дн. Нажмите, чтобы открыть.",
    },
    noReplyContacted: {
      h: "Лид не отвечает {n} ч, попробуйте снова. Нажмите, чтобы открыть.",
      d: "Лид не отвечает {n} дн., попробуйте снова. Нажмите, чтобы открыть.",
    },
    lostFollowUp: "Свяжитесь снова с лидом, проигранным {n} дн. назад. Нажмите, чтобы открыть.",
    untouchedManager: "С лидом никто не связывался {n} ч. Нажмите, чтобы открыть.",
    summary: "Срочных напоминаний: {n}. Нажмите, чтобы открыть CRM.",
    test: "Тестовое уведомление: ваш телефон получает срочные оповещения CRM.",
  },
};

const parse = (raw: string): Record<string, unknown> => {
  try {
    const v = JSON.parse(raw) as unknown;
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

const num = (v: unknown): string => (typeof v === "number" && Number.isFinite(v) ? String(v) : "");

/** Acil bildirimin ntfy metni. Gövdeden yalnız süre ve "temas var mı" okunur; müşteri bilgisi okunmaz. */
export function ntfyText(n: Pick<Notification, "type" | "body">, lang: PushLang): string {
  const t = TEXT[lang];
  const b = parse(n.body);
  const hours = num(b["hours"]);
  if (n.type === "lead_no_reply") {
    const set = b["contacted"] === true ? t.noReplyContacted : t.noReplyNone;
    return (b["unit"] === "d" ? set.d : set.h).replace("{n}", hours);
  }
  if (n.type === "lead_lost_followup") return t.lostFollowUp.replace("{n}", hours);
  if (n.type === "lead_untouched_manager") return t.untouchedManager.replace("{n}", hours);
  return t.assigned;
}

/* ---------------- Gönderici ---------------- */

export interface NtfySenderDeps {
  store: NtfyChannelStore;
  transport: NtfyTransport;
  clock: Clock;
  logger: Logger;
  /** Dokununca açılacak CRM kökü (https://crm…); boşsa bağlantı verilmez. */
  publicBaseUrl: string;
  /** Günde en çok bu kadar ntfy mesajı (bütün kullanıcılar); 0 = sınırsız. */
  dailyLimit: number;
  /** Pasif kullanıcılar; verilmezse süzülmez. Hata ya da null: süzülmez (fail-open). */
  inactiveUserIds?: (() => Promise<ReadonlySet<string> | null>) | undefined;
  timeZone?: string | undefined;
}

/** Acil bildirimleri kişinin ntfy kanalına yollar. Hatalar yutulur ve loglanır (zil ve Web Push etkilenmez). */
export class NtfySender implements PushSender {
  private day = "";
  private count = 0;
  private warnedDay = "";

  constructor(private readonly deps: NtfySenderDeps) {}

  async send(n: Notification): Promise<void> {
    if (!NTFY_URGENT_TYPES.has(n.type)) return;
    await this.deliver(n.userId, n.type, (lang) => ({
      message: ntfyText(n, lang),
      click: this.link(n.leadId),
    }));
  }

  async sendSummary(userId: string, items: readonly Notification[]): Promise<void> {
    const urgent = items.filter((n) => NTFY_URGENT_TYPES.has(n.type));
    if (urgent.length === 0) return;
    if (urgent.length === 1) return this.send(urgent[0]!);
    await this.deliver(userId, "summary", (lang) => ({
      message: TEXT[lang].summary.replace("{n}", String(urgent.length)),
      click: this.link(null),
    }));
  }

  /** Kullanıcının "Deneme gönder" düğmesi: kanal yoksa, tavan dolduysa ya da ntfy hata verirse hata döner. */
  async sendTest(userId: string): Promise<Result<{ ok: true }, RuleError>> {
    const channel = await this.deps.store.get(userId);
    if (!channel) return err(new RuleError("ntfy.not_active", "Telefonda sesli uyarı kapalı.", {}));
    if (!this.take()) return err(new RuleError("ntfy.limit", "Bugünkü telefon uyarısı sınırı doldu.", {}));
    try {
      await this.deps.transport.publish(this.message(channel, TEXT[channel.lang].test, this.link(null)));
      return ok({ ok: true });
    } catch (error) {
      this.deps.logger.warn("ntfy deneme bildirimi gönderilemedi", { userId, error });
      return err(new RuleError("ntfy.send_failed", "Deneme bildirimi gönderilemedi.", {}));
    }
  }

  private async deliver(
    userId: string,
    type: string,
    build: (lang: PushLang) => { message: string; click: string | undefined },
  ): Promise<void> {
    const { store, transport, logger } = this.deps;
    try {
      const channel = await store.get(userId);
      if (!channel) return;
      if (await this.inactive(userId)) return;
      if (!this.take()) return;
      const { message, click } = build(channel.lang);
      await transport.publish(this.message(channel, message, click));
    } catch (error) {
      logger.warn("ntfy bildirimi gönderilemedi", { userId, type, error });
    }
  }

  private message(channel: NtfyChannel, message: string, click: string | undefined): NtfyMessage {
    return {
      topic: channel.topic,
      title: TEXT[channel.lang].title,
      message,
      priority: NTFY_PRIORITY,
      click,
      tags: ["rotating_light"],
    };
  }

  private link(leadId: string | null): string | undefined {
    const base = this.deps.publicBaseUrl;
    if (!base) return undefined;
    return leadId ? leadLink(base, leadId) : `${base}/`;
  }

  private async inactive(userId: string): Promise<boolean> {
    const fn = this.deps.inactiveUserIds;
    if (!fn) return false;
    const set = await fn().catch(() => null);
    return set?.has(userId) ?? false;
  }

  /** Günlük tavandan bir mesaj düşer; tavan dolduysa false (günde bir kez loglanır). */
  private take(): boolean {
    const { dailyLimit, clock, logger } = this.deps;
    if (dailyLimit <= 0) return true;
    const today = calendarDay(clock.now(), this.deps.timeZone ?? DEFAULT_TIME_ZONE);
    if (today !== this.day) {
      this.day = today;
      this.count = 0;
    }
    if (this.count >= dailyLimit) {
      if (this.warnedDay !== today) {
        this.warnedDay = today;
        logger.warn("ntfy günlük sınırı doldu; bugün telefon uyarısı gönderilmeyecek", { dailyLimit });
      }
      return false;
    }
    this.count += 1;
    return true;
  }
}

/* ---------------- Kullanıcının kendi kanalı ---------------- */

export interface NtfyStatus {
  /** Sunucuda özellik açık mı. */
  enabled: boolean;
  /** Bu kullanıcı için açık mı. */
  active: boolean;
  topic: string | null;
  /** Telefonda ntfy uygulamasını açıp kanala abone eden bağlantı (`ntfy://…`). */
  subscribeUrl: string | null;
  /** ntfy sunucusunun adı (elle abone olurken yazılır). */
  server: string;
}

export interface NtfyChannelsDeps {
  store: NtfyChannelStore;
  topics: TopicGenerator;
  clock: Clock;
  /** ntfy sunucusu (https://ntfy.sh); boşsa özellik kapalı. */
  baseUrl: string;
  sender: Pick<NtfySender, "sendTest"> | null;
}

/** Kullanıcının kendi kanalını açma, yenileme, kapatma ve deneme uçlarının iş kuralı. Herkes yalnız kendisininkini. */
export class NtfyChannels {
  constructor(private readonly deps: NtfyChannelsDeps) {}

  private get enabled(): boolean {
    return Boolean(this.deps.baseUrl && this.deps.sender);
  }

  private server(): { host: string; secure: boolean } {
    try {
      const u = new URL(this.deps.baseUrl);
      return { host: u.host, secure: u.protocol === "https:" };
    } catch {
      return { host: "", secure: true };
    }
  }

  async status(actor: { userId: string }): Promise<NtfyStatus> {
    const { host, secure } = this.server();
    if (!this.enabled) return { enabled: false, active: false, topic: null, subscribeUrl: null, server: host };
    const c = await this.deps.store.get(actor.userId);
    const query = `display=Unixpadel+CRM${secure ? "" : "&secure=false"}`;
    return {
      enabled: true,
      active: Boolean(c),
      topic: c?.topic ?? null,
      subscribeUrl: c ? `ntfy://${host}/${c.topic}?${query}` : null,
      server: host,
    };
  }

  /** Açar; kanal zaten varsa adı korunur, yalnız dil güncellenir. */
  async enable(actor: { userId: string }, lang: unknown): Promise<Result<NtfyStatus, RuleError>> {
    if (!this.enabled) return err(disabled());
    const known = await this.deps.store.get(actor.userId);
    await this.write(actor.userId, known?.topic ?? this.deps.topics.next(), lang, known?.createdAt);
    return ok(await this.status(actor));
  }

  /** Yeni kanal adı: eski kanala artık gönderilmez; telefonda yeniden abone olunur. */
  async regenerate(actor: { userId: string }, lang: unknown): Promise<Result<NtfyStatus, RuleError>> {
    if (!this.enabled) return err(disabled());
    const known = await this.deps.store.get(actor.userId);
    if (!known) return err(new RuleError("ntfy.not_active", "Telefonda sesli uyarı kapalı.", {}));
    await this.write(actor.userId, this.deps.topics.next(), lang ?? known.lang, known.createdAt);
    return ok(await this.status(actor));
  }

  async disable(actor: { userId: string }): Promise<NtfyStatus> {
    await this.deps.store.remove(actor.userId);
    return this.status(actor);
  }

  async test(actor: { userId: string }): Promise<Result<{ ok: true }, RuleError>> {
    if (!this.enabled || !this.deps.sender) return err(disabled());
    return this.deps.sender.sendTest(actor.userId);
  }

  private async write(userId: string, topic: string, lang: unknown, createdAt: Date | undefined): Promise<void> {
    const now = this.deps.clock.now();
    await this.deps.store.upsert({
      userId,
      topic,
      lang: isPushLang(lang) ? lang : "tr",
      createdAt: createdAt ?? now,
      updatedAt: now,
    });
  }
}

const disabled = () => new RuleError("ntfy.disabled", "Telefonda sesli uyarı bu sunucuda kapalı.", {});

/* ---------------- Birleştirme ve test yardımcıları ---------------- */

/**
 * Birden fazla anlık kanalı (Web Push, ntfy) tek `PushSender` yapar. Her kanal ayrı çalışır; biri hata verirse
 * diğeri yine gönderir, ilk hata sonda fırlar (çağıran loglar). Hiç kanal yoksa null.
 */
export function combinePushSenders(...senders: (PushSender | null | undefined)[]): PushSender | null {
  const list = senders.filter((s): s is PushSender => Boolean(s));
  if (list.length === 0) return null;
  if (list.length === 1) return list[0]!;
  const all = async (fn: (s: PushSender) => Promise<void>) => {
    const results = await Promise.allSettled(list.map(fn));
    const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (failed) throw failed.reason;
  };
  return {
    send: (n) => all((s) => s.send(n)),
    sendSummary: (userId, items) => all((s) => s.sendSummary(userId, items)),
  };
}

export class InMemoryNtfyChannelStore implements NtfyChannelStore {
  rows: NtfyChannel[] = [];
  async get(userId: string) {
    const r = this.rows.find((x) => x.userId === userId);
    return r ? { ...r } : undefined;
  }
  async upsert(c: NtfyChannel) {
    this.rows = [...this.rows.filter((x) => x.userId !== c.userId), { ...c }];
  }
  async remove(userId: string) {
    this.rows = this.rows.filter((x) => x.userId !== userId);
  }
}

export class RecordingNtfyTransport implements NtfyTransport {
  sent: NtfyMessage[] = [];
  failWith: Error | null = null;
  async publish(m: NtfyMessage) {
    if (this.failWith) throw this.failWith;
    this.sent.push({ ...m });
  }
}

/** Testler: sırayla `unx-000…1`, `unx-000…2`. */
export class SequentialTopicGenerator implements TopicGenerator {
  private n = 0;
  next() {
    this.n += 1;
    return `unx-${String(this.n).padStart(20, "0")}`;
  }
}
