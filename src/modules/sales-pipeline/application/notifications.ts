/**
 * Bildirimler: domain olaylarına abone olur, aşama motorunu çağırmaz (Genel plan). Bildirim, e-posta ve push
 * hatası lead akışını bozmaz; loglanır (olaylar transaction sonrası yayınlanır).
 *
 * Olaydan doğanlar (bu dosya):
 *   - `LeadCreated`: atanan satışçıya zil + e-posta (Faz 2).
 *   - `LeadAssigned`: lead başka birine verildiyse yeni sorumluya zil (2026-11-23; elle atama ve devir).
 *   - `LeadFormResubmitted`: açık lead'in sahibine "formu tekrar doldurdu".
 * Zamana bağlı olanlar (iş vadesi, bekleyen lead, havuza düşen lead) `notificationSweeps.ts`'tedir.
 * Her yeni bildirim, kişinin abone tarayıcılarına Web Push olarak da gider (`push.ts`).
 */
import type { Clock, IdGenerator, Logger } from "../../shared/kernel";
import {
  calendarDay,
  isHotLead,
  type DomainEvent,
  type DomainEventPublisher,
  type Lead,
  type UnitOfWork,
} from "../domain";
import type { Actor, PoolAlerts } from "./types";

export const NOTIFICATION_TYPES = [
  "lead_assigned",
  "lead_transferred",
  "form_resubmitted",
  "activity_due",
  "activity_overdue",
  "hot_untouched",
  "hot_untouched_manager",
  "activity_overdue_manager",
  "lead_untouched",
  "lead_untouched_manager",
  "pool_lead",
  "lead_no_reply",
  "lead_lost_followup",
  // Satışçı tatili (2026-12-10): ekip "havuzda yeni lead" alır; tatilci "tatilin bitti".
  "vacation_pool_lead",
  "vacation_pool_released",
  // Yönetici havuzu dağıttı (2026-12-10): kişiye aldığı lead sayısıyla tek özet.
  "pool_distributed",
  // Yönetici seçtiği lead'leri toplu verdi (2026-12-22): kişiye lead sayısıyla tek özet.
  "leads_assigned",
  // Kaybedildi'den bir yıl sonra dönen lead'ler (2026-12-23): sorumluya tek özet.
  "leads_returned",
  "vacation_ended",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Yöneticiye giden uyarılar (K2: aynı lead için yöneticiye günde en çok bir tanesi). */
export const MANAGER_ALERT_TYPES = [
  "activity_overdue_manager",
  "hot_untouched_manager",
  "lead_untouched_manager",
] as const satisfies readonly NotificationType[];

/** Cihazda üst üste birikmeyen türler: push aynı türün önceki bildiriminin yerine geçer (`tag`). */
export const COLLAPSED_PUSH_TYPES: ReadonlySet<NotificationType> = new Set([...MANAGER_ALERT_TYPES, "pool_lead"]);

export interface Notification {
  id: string;
  userId: string;
  type: NotificationType;
  leadId: string | null;
  /** Düz metin başlık (e-posta ve yedek görünüm için, TR). Arayüz `type` + `body` ile kendi dilinde yazar. */
  title: string;
  /** JSON: { leadName, company, country, source, isTest } + türe göre { subject, activityType, hours, ownerId, fromUserId } */
  body: string;
  createdAt: Date;
  readAt: Date | null;
  /** Aynı kişiye aynı anahtarla ikinci bildirim yazılmaz (zamanlı işler); yoksa tekilleştirme yapılmaz. */
  dedupeKey?: string | null | undefined;
}

export interface NotificationStore {
  /** false: aynı `dedupeKey` ile bildirim zaten var, satır yazılmadı. */
  insert(n: Notification): Promise<boolean>;
  listForUser(userId: string, limit: number): Promise<Notification[]>;
  unreadCount(userId: string): Promise<number>;
  /** Yalnız sahibi okundu yapabilir; satır yoksa ya da başkasınınsa false. */
  markRead(id: string, userId: string, now: Date): Promise<boolean>;
  markAllRead(userId: string, now: Date): Promise<number>;
  /** Kişiye bu lead için verilen türlerden `since` sonrası yazılmış bildirim var mı. */
  hasRecent(userId: string, leadId: string, types: readonly NotificationType[], since: Date): Promise<boolean>;
  /** Kişinin bu lead için bu türdeki `keepId` dışındaki bildirimlerini siler (zincirde yenisi eskisinin yerine geçer). */
  deleteOthers(userId: string, leadId: string, type: NotificationType, keepId: string): Promise<number>;
  /** Bu lead için bu türdeki, `exceptUserId` dışındaki herkesin bildirimini siler (havuz lead'i üstlenildi). */
  deleteForLead(leadId: string, type: NotificationType, exceptUserId: string): Promise<number>;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

export interface DirectoryUser {
  id: string;
  name: string;
  email: string | null;
}

/** Kullanıcı rehberi (ad, e-posta): şirket kullanıcı tablosu; bootstrap bağlar. */
export interface UserDirectory {
  findById(userId: string): Promise<DirectoryUser | undefined>;
}

/** Anlık kanal (Web Push); bildirim satırı yazıldıktan sonra çağrılır. */
export interface PushSender {
  send(n: Notification): Promise<void>;
  /** Aynı kişiye bir turda birden fazla bildirim: tek push ("N yeni bildirim"). */
  sendSummary(userId: string, items: readonly Notification[]): Promise<void>;
}

/** Bildirimi yazar; yeni satırsa push'a da verir. Push hatası yutulur ve loglanır. */
export class NotificationDelivery {
  constructor(
    private readonly deps: { notifications: NotificationStore; push?: PushSender | null | undefined; logger: Logger },
  ) {}

  /** true: bildirim yazıldı (tekrar değil). */
  async deliver(n: Notification): Promise<boolean> {
    if (!(await this.record(n))) return false;
    await this.pushAll([n]);
    return true;
  }

  /** Yalnız zile yazar (push yok); toplu işler push'u sonra `pushAll` ile kişi başına bir kez yollar. */
  async record(n: Notification): Promise<boolean> {
    if (!(await this.deps.notifications.insert(n))) return false;
    this.deps.logger.info("bildirim yazıldı", { leadId: n.leadId, userId: n.userId, type: n.type });
    return true;
  }

  hasRecent(userId: string, leadId: string, types: readonly NotificationType[], since: Date): Promise<boolean> {
    return this.deps.notifications.hasRecent(userId, leadId, types, since);
  }

  /** Yeni yazılan `n`, kişinin aynı lead için aynı türdeki önceki bildirimlerinin yerine geçer (onları siler). */
  supersede(n: Notification): Promise<number> {
    if (!n.leadId) return Promise.resolve(0);
    return this.deps.notifications.deleteOthers(n.userId, n.leadId, n.type, n.id);
  }

  /** Kişi başına tek push: tek bildirimse kendisi, birden fazlaysa özet (K4). */
  async pushAll(written: readonly Notification[]): Promise<void> {
    const { push, logger } = this.deps;
    if (!push || !written.length) return;
    const byUser = new Map<string, Notification[]>();
    for (const n of written) byUser.set(n.userId, [...(byUser.get(n.userId) ?? []), n]);
    for (const [userId, items] of byUser) {
      const sent = items.length === 1 ? push.send(items[0]!) : push.sendSummary(userId, items);
      await sent.catch((error: unknown) =>
        logger.warn("push gönderilemedi", { userId, type: items[0]!.type, count: items.length, error }),
      );
    }
  }
}

export interface LeadNotifierDeps {
  uow: UnitOfWork;
  notifications: NotificationStore;
  /** Web Push; yoksa yalnız zil (ve e-posta). */
  push?: PushSender | null | undefined;
  /** null: e-posta kapalı (SMTP yapılandırılmadı); yalnız uygulama içi. */
  email: EmailSender | null;
  users: UserDirectory;
  clock: Clock;
  ids: IdGenerator;
  logger: Logger;
  /** Bağlantı kökü (https://crm…); boşsa e-postada bağlantı yerine lead kimliği yazılır. */
  publicBaseUrl: string;
  /**
   * Aktif satış ekibi (2026-12-10): tatil yüzünden havuza düşen lead'i bunlar duyar (tatildekiler ve işlemi yapan
   * hariç). Verilmezse ekip uyarısı gitmez.
   */
  salesTeam?: (() => Promise<readonly string[]>) | undefined;
  timeZone?: string | undefined;
}

export const leadLink = (baseUrl: string, leadId: string): string =>
  baseUrl ? `${baseUrl}/#/lead/${leadId}` : `#/lead/${leadId}`;

export class LeadNotifier implements DomainEventPublisher, PoolAlerts {
  private readonly delivery: NotificationDelivery;

  constructor(private readonly deps: LeadNotifierDeps) {
    this.delivery = new NotificationDelivery(deps);
  }

  async publish(events: readonly DomainEvent[]): Promise<void> {
    // Yeni lead'in ilk ataması `LeadCreated` ile bildirilir; aynı partideki `LeadAssigned` ikinci bildirim açmaz.
    const created = new Set(events.filter((e) => e.type === "LeadCreated").map((e) => e.leadId));
    for (const e of events) {
      // Havuzdan üstlenildi: ekipteki öbür kişilerin "havuzda yeni lead" bildirimi kalkar (tıklayınca boş sayfa yok).
      if (e.type === "LeadAssigned" && e.from === null && e.to) {
        const to = e.to;
        await this.guard(e.leadId, to, () => this.deps.notifications.deleteForLead(e.leadId, "vacation_pool_lead", to));
      }
      // Kişinin kendi yaptığı işlem (kendi açtığı lead, havuzdan üstlenme) için bildirim gitmez.
      if (e.type === "LeadCreated" && e.pooledForUserId && !e.assignedUserId) {
        const forUserId = e.pooledForUserId;
        await this.guard(e.leadId, forUserId, () => this.poolLead(e.leadId, forUserId, e.actorUserId));
      } else if (e.type === "LeadCreated" && e.assignedUserId && e.assignedUserId !== e.actorUserId) {
        const userId = e.assignedUserId;
        await this.guard(e.leadId, userId, async () => {
          const lead = await this.notify(e.leadId, userId, "lead_assigned");
          if (lead) await this.sendEmail(lead, userId);
        });
      } else if (e.type === "LeadAssigned" && e.to && e.to !== e.actorUserId && !e.bulk && !created.has(e.leadId)) {
        const userId = e.to;
        const extra = e.from ? { fromUserId: e.from } : {};
        await this.guard(e.leadId, userId, () =>
          this.notify(e.leadId, userId, e.from ? "lead_transferred" : "lead_assigned", extra),
        );
      } else if (e.type === "LeadFormResubmitted" && e.assignedUserId) {
        const userId = e.assignedUserId;
        await this.guard(e.leadId, userId, () => this.notify(e.leadId, userId, "form_resubmitted"));
      }
    }
  }

  private guard(leadId: string | null, userId: string, fn: () => Promise<unknown>): Promise<unknown> {
    return fn().catch((error: unknown) => this.deps.logger.error("bildirim yazılamadı", { leadId, userId, error }));
  }

  /**
   * Tatil yüzünden havuza düşenleri duyacak kişiler: aktif satış ekibi, bugün tatilde olanlar ve işlemi yapan hariç.
   * Ekip dizini verilmediyse boş (uyarı gitmez).
   */
  private async poolAudience(exclude: readonly (string | null)[]): Promise<string[]> {
    const team = (await this.deps.salesTeam?.()) ?? [];
    if (!team.length) return [];
    const today = calendarDay(this.deps.clock.now(), this.deps.timeZone);
    const away = await this.deps.uow.run((repos) => repos.vacations.activeUserIds(today));
    return [...new Set(team)].filter((id) => !away.has(id) && !exclude.includes(id));
  }

  private async userName(userId: string): Promise<string> {
    return (await this.deps.users.findById(userId).catch(() => undefined))?.name ?? "";
  }

  /** Tatildekinin yeni lead'i havuza düştü: ekipteki herkese zil + push ("üstlenebilirsin"). */
  private async poolLead(leadId: string, forUserId: string, actorUserId: string | null): Promise<void> {
    const { uow, clock, ids } = this.deps;
    const audience = await this.poolAudience([forUserId, actorUserId]);
    if (!audience.length) return;
    const lead = await uow.run((repos) => repos.leads.findById(leadId));
    if (!lead || lead.assignedUserId !== null) return;
    const forName = await this.userName(forUserId);
    const now = clock.now();
    const written: Notification[] = [];
    for (const userId of audience) {
      const n: Notification = {
        id: ids.next(),
        userId,
        type: "vacation_pool_lead",
        leadId: lead.id,
        title: `Ortak havuzda yeni lead: ${lead.fullName}`,
        body: JSON.stringify({ ...bodyOf(lead), forUserId, forName }),
        createdAt: now,
        readAt: null,
      };
      if (await this.delivery.record(n)) written.push(n);
    }
    await this.delivery.pushAll(written);
  }

  /** PoolAlerts: tatile çıkanın açık lead'leri havuza bırakıldı; ekibe kişi başına tek özet. */
  async leadsReleased(input: { forUserId: string; leadIds: readonly string[]; actorUserId: string }): Promise<void> {
    if (!input.leadIds.length) return;
    const audience = await this.poolAudience([input.forUserId, input.actorUserId]);
    if (!audience.length) return;
    const forName = await this.userName(input.forUserId);
    const now = this.deps.clock.now();
    const count = input.leadIds.length;
    const written: Notification[] = [];
    for (const userId of audience) {
      const n: Notification = {
        id: this.deps.ids.next(),
        userId,
        type: "vacation_pool_released",
        leadId: null,
        title: `${forName || "Bir satışçı"} tatile çıktı: ${count} lead ortak havuzda`,
        body: JSON.stringify({ forUserId: input.forUserId, forName, count }),
        createdAt: now,
        readAt: null,
      };
      if (await this.delivery.record(n)) written.push(n);
    }
    await this.delivery.pushAll(written);
  }

  /** PoolAlerts: yönetici havuzu dağıttı; her kişiye (yapan hariç) aldığı lead sayısıyla tek zil + push. */
  async poolDistributed(input: {
    byUser: readonly { userId: string; count: number }[];
    actorUserId: string;
  }): Promise<void> {
    const forName = await this.userName(input.actorUserId);
    const now = this.deps.clock.now();
    const written: Notification[] = [];
    for (const { userId, count } of input.byUser) {
      if (count <= 0 || userId === input.actorUserId) continue;
      const n: Notification = {
        id: this.deps.ids.next(),
        userId,
        type: "pool_distributed",
        leadId: null,
        title: `${forName || "Yönetici"} sana ortak havuzdan ${count} lead verdi`,
        body: JSON.stringify({ forUserId: input.actorUserId, forName, count }),
        createdAt: now,
        readAt: null,
      };
      if (await this.delivery.record(n)) written.push(n);
    }
    await this.delivery.pushAll(written);
  }

  /** PoolAlerts: yönetici lead'leri toplu verdi; kişiye (kendisi değilse) tek zil + push. */
  async leadsAssigned(input: { userId: string; count: number; actorUserId: string }): Promise<void> {
    const { userId, count, actorUserId } = input;
    if (count <= 0 || userId === actorUserId) return;
    const forName = await this.userName(actorUserId);
    await this.delivery.deliver({
      id: this.deps.ids.next(),
      userId,
      type: "leads_assigned",
      leadId: null,
      title: `${forName || "Yönetici"} sana ${count} lead verdi`,
      body: JSON.stringify({ forUserId: actorUserId, forName, count }),
      createdAt: this.deps.clock.now(),
      readAt: null,
    });
  }

  /** PoolAlerts: Kaybedildi'den dönenler; her sorumluya lead sayısıyla tek zil + push. */
  async leadsReturned(input: { byUser: readonly { userId: string; count: number }[] }): Promise<void> {
    for (const { userId, count } of input.byUser) {
      if (count <= 0) continue;
      await this.guard(null, userId, () =>
        this.delivery.deliver({
          id: this.deps.ids.next(),
          userId,
          type: "leads_returned",
          leadId: null,
          title: `Kaybedildi'de 1 yılı dolan ${count} lead Yeni lead'e döndü`,
          body: JSON.stringify({ count }),
          createdAt: this.deps.clock.now(),
          readAt: null,
        }),
      );
    }
  }

  /** PoolAlerts: tatilin süresi doldu; kişiye zil + push. */
  async vacationEnded(userId: string): Promise<void> {
    await this.delivery.deliver({
      id: this.deps.ids.next(),
      userId,
      type: "vacation_ended",
      leadId: null,
      title: "Tatilin bitti; yeni lead'ler yine sana geliyor",
      body: JSON.stringify({}),
      createdAt: this.deps.clock.now(),
      readAt: null,
    });
  }

  private async notify(
    leadId: string,
    userId: string,
    type: NotificationType,
    extra: Record<string, unknown> = {},
  ): Promise<Lead | undefined> {
    const { uow, clock, ids } = this.deps;
    const lead = await uow.run((repos) => repos.leads.findById(leadId));
    if (!lead) return undefined;
    await this.delivery.deliver({
      id: ids.next(),
      userId,
      type,
      leadId: lead.id,
      title: `${TITLE[type] ?? titlePrefix(lead)}: ${lead.fullName}`,
      body: JSON.stringify({ ...bodyOf(lead), ...extra }),
      createdAt: clock.now(),
      readAt: null,
    });
    return lead;
  }

  private async sendEmail(lead: Lead, userId: string): Promise<void> {
    const { email, users, logger, publicBaseUrl } = this.deps;
    if (!email) return;
    const user = await users.findById(userId).catch(() => undefined);
    if (!user?.email) {
      logger.warn("e-posta bildirimi: kullanıcının e-postası yok", { leadId: lead.id, userId });
      return;
    }
    const lines = [
      `Merhaba ${user.name || ""},`.trim(),
      "",
      `Size yeni bir lead atandı: ${lead.fullName}${lead.company ? ` (${lead.company})` : ""}.`,
      `Ülke: ${lead.country ?? "-"} · Kaynak: ${lead.source}${lead.isTest ? " · TEST" : ""}`,
      "",
      `Lead'i açın: ${leadLink(publicBaseUrl, lead.id)}`,
      "",
      "Bu ileti Unixpadel CRM tarafından otomatik gönderildi.",
    ];
    try {
      await email.send({ to: user.email, subject: `${titlePrefix(lead)}: ${lead.fullName}`, text: lines.join("\n") });
      logger.info("e-posta bildirimi gönderildi", { leadId: lead.id, userId });
    } catch (err: unknown) {
      logger.warn("e-posta bildirimi gönderilemedi", { leadId: lead.id, userId, error: err });
    }
  }
}

/**
 * Düz metin başlık öneki (TR; yedek görünüm). `lead_assigned` lead'e göre "Yeni lead" / "Yeni lead · 3 ayda kurulum"
 * alır (2026-12-01: "Sıcak lead" artık Teklif aşamasının adı).
 */
const TITLE: Partial<Record<NotificationType, string>> = {
  lead_transferred: "Lead size devredildi",
  form_resubmitted: "Formu tekrar doldurdu",
};

/** Faz 7g (§4.8): kurulumu "3 ay içinde" olan açık lead bunu başlıkta söyler; başka değişiklik yok. */
export const titlePrefix = (lead: Lead): string => (isHotLead(lead) ? "Yeni lead · 3 ayda kurulum" : "Yeni lead");

export const bodyOf = (lead: Lead) => ({
  leadName: lead.fullName,
  company: lead.company,
  country: lead.country,
  source: lead.source,
  isTest: lead.isTest,
});

export class NotificationQueries {
  constructor(
    private readonly store: NotificationStore,
    private readonly clock: Clock,
  ) {}

  async list(actor: Actor, limit = 50): Promise<{ items: Notification[]; unreadCount: number }> {
    const [items, unreadCount] = await Promise.all([
      this.store.listForUser(actor.userId, limit),
      this.store.unreadCount(actor.userId),
    ]);
    return { items, unreadCount };
  }

  markRead(id: string, actor: Actor): Promise<boolean> {
    return this.store.markRead(id, actor.userId, this.clock.now());
  }

  markAllRead(actor: Actor): Promise<number> {
    return this.store.markAllRead(actor.userId, this.clock.now());
  }
}

/** Bellek içi depo ve sahte göndericiler (testler). */
export class InMemoryNotificationStore implements NotificationStore {
  rows: Notification[] = [];
  async insert(n: Notification) {
    if (n.dedupeKey && this.rows.some((r) => r.userId === n.userId && r.dedupeKey === n.dedupeKey)) return false;
    this.rows.push({ ...n });
    return true;
  }
  async listForUser(userId: string, limit: number) {
    return this.rows
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }
  async unreadCount(userId: string) {
    return this.rows.filter((r) => r.userId === userId && !r.readAt).length;
  }
  async markRead(id: string, userId: string, now: Date) {
    const r = this.rows.find((x) => x.id === id && x.userId === userId);
    if (!r) return false;
    if (!r.readAt) r.readAt = now;
    return true;
  }
  async hasRecent(userId: string, leadId: string, types: readonly NotificationType[], since: Date) {
    return this.rows.some(
      (r) => r.userId === userId && r.leadId === leadId && types.includes(r.type) && r.createdAt > since,
    );
  }
  async deleteOthers(userId: string, leadId: string, type: NotificationType, keepId: string) {
    const before = this.rows.length;
    this.rows = this.rows.filter(
      (r) => !(r.userId === userId && r.leadId === leadId && r.type === type && r.id !== keepId),
    );
    return before - this.rows.length;
  }
  async deleteForLead(leadId: string, type: NotificationType, exceptUserId: string) {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => !(r.leadId === leadId && r.type === type && r.userId !== exceptUserId));
    return before - this.rows.length;
  }
  async markAllRead(userId: string, now: Date) {
    let n = 0;
    for (const r of this.rows) {
      if (r.userId === userId && !r.readAt) {
        r.readAt = now;
        n += 1;
      }
    }
    return n;
  }
}

export class RecordingEmailSender implements EmailSender {
  sent: EmailMessage[] = [];
  failWith: Error | null = null;
  async send(m: EmailMessage) {
    if (this.failWith) throw this.failWith;
    this.sent.push(m);
  }
}

export class StaticUserDirectory implements UserDirectory {
  constructor(private readonly users: DirectoryUser[]) {}
  async findById(id: string) {
    return this.users.find((u) => u.id === id);
  }
}
