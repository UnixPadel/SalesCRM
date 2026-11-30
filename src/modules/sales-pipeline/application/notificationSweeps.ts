/**
 * Zamana bağlı bildirimler (2026-11-23; genişleme 2026-11-30). Olaydan doğmazlar; zamanlayıcı birkaç dakikada bir
 * tarar:
 *
 *   - `activity_due`      planlı işin saati geldi (son 24 saatte vadesi dolan açık iş) → lead'in sorumlusuna.
 *   - `activity_overdue`  iş 24 saattir yapılmadı (vadesi 24–72 saat önce dolmuş) → sorumluya ikinci kez.
 *   - `activity_overdue_manager`  iş `overdueManagerHours` (48) saattir yapılmadı → yöneticilere.
 *   - `hot_untouched`     sıcak lead'e `hotRepHours` saattir dokunulmadı → sorumluya.
 *   - `hot_untouched_manager`  aynı lead `hotManagerHours` saati de geçti → yöneticilere.
 *   - `lead_untouched`    sıcak olmayan lead'e açılışından beri hiç temas edilmedi (`untouchedRepHours`, 48) → sorumluya.
 *   - `lead_untouched_manager`  aynı lead `untouchedManagerHours` (72) saati de geçti → yöneticilere.
 *   - `pool_lead`         canlı gelen lead ülke kuralı olmadığı için havuza düştü → yöneticilere.
 *
 * "Dokunma": temas kaydı, tamamlanan iş ya da elle aşama değişikliği (en yenisi; hiçbiri yoksa lead'in açılışı).
 * İleri tarihli planlı işi olan lead bekliyor sayılmaz. Süre takvim saatidir (hafta sonu ve gece dahil).
 *
 * Kalabalığı önleyen kurallar:
 *   - Her bildirim bir anahtarla yazılır (iş + vade, lead + son dokunma, lead): aynı durum için kişi bir kez uyarılır;
 *     iş ertelenirse ya da lead'e dokunulursa sayaç yeniden başlar.
 *   - K1: yeni kurallar ilk çalıştıkları anı kaydeder (`RuleStarts`); eşiği o andan önce aşılmış ya da o andan önce
 *     açılmış kayıtlar için bildirim yazılmaz. Pencereler ayrıca geriye doğru sınırlıdır (sunucu uzun süre kapalı
 *     kaldıysa da eski kayıtlar için bildirim yağmaz).
 *   - K2: bir yönetici aynı lead için 24 saatte en çok bir uyarı alır (`MANAGER_ALERT_TYPES`); lead'in sahibi
 *     yöneticiyse kendi lead'i için yönetici uyarısı almaz (sorumlu olarak zaten uyarıldı).
 *   - K3: açık işi olan lead "hiç temas edilmedi" sayılmaz; işin kendi bildirimleri yeter.
 *   - K4: bir turda yazılanlar sonunda kişi başına tek push ile gider (birden fazlaysa özet).
 *   - K5: durumu çözülmüş okunmamış uyarılar her turda okundu sayılır (`SweepSource.resolveStale`).
 *   - K6: `quietHours` içinde zile yazılır, push gönderilmez.
 */
import type { Clock, IdGenerator, Logger } from "../../shared/kernel";
import { DEFAULT_TIME_ZONE } from "../domain";
import { RESUBMIT_SUBJECT } from "./createLead";
import {
  MANAGER_ALERT_TYPES,
  type Notification,
  type NotificationDelivery,
  type NotificationType,
} from "./notifications";

const HOUR = 3_600_000;
/** İşin vadesinden bu kadar sonra "gecikti" bildirimi gider. */
export const OVERDUE_AFTER_HOURS = 24;
/** Vadesi bundan eski işler için bildirim açılmaz. */
export const OVERDUE_LOOKBACK_HOURS = 72;
/** Yönetici eşiği bundan uzun süre önce aşıldıysa bildirim açılmaz (sunucu kapalı kaldıysa yağmasın). */
export const ESCALATION_WINDOW_HOURS = 24;
/** Son dokunması bundan eski sıcak lead'ler için bildirim açılmaz (eski kayıt yağmasın). */
export const HOT_LOOKBACK_DAYS = 14;
/** Açılışı bundan eski lead'ler "hiç temas edilmedi" sayılmaz. */
export const UNTOUCHED_LOOKBACK_DAYS = 14;
/** Gerçek oluşma anı bundan eski havuz lead'i (geç işlenen yedek senkron, ilk tablo eşitlemesi) bildirilmez. */
export const POOL_LOOKBACK_HOURS = 24;
/** K2: yönetici aynı lead için bu süre içinde ikinci uyarı almaz. */
export const MANAGER_COOLDOWN_HOURS = 24;

interface LeadRef {
  leadId: string;
  leadName: string;
  company: string;
  country: string | null;
}

export interface DueActivityRow extends LeadRef {
  activityId: string;
  activityType: string;
  subject: string;
  dueAt: Date;
  autoCreated: boolean;
  userId: string;
}

export interface IdleHotLeadRow extends LeadRef {
  userId: string;
  lastTouchAt: Date;
}

export interface UntouchedLeadRow extends LeadRef {
  userId: string;
  createdAt: Date;
}

export interface PoolLeadRow extends LeadRef {
  source: string;
  createdAt: Date;
}

export interface SweepSource {
  /** Açık (bitmemiş) işler: vade `(after, until]`; lead açık aşamada, sorumlusu var, test değil. */
  dueActivities(after: Date, until: Date): Promise<DueActivityRow[]>;
  /** Sıcak, açık, sorumlusu olan, ileri tarihli işi olmayan lead'ler: son dokunma `(after, until]`. */
  idleHotLeads(after: Date, until: Date, now: Date): Promise<IdleHotLeadRow[]>;
  /**
   * Sıcak olmayan, açık, sorumlusu olan, test olmayan ve hiç dokunulmamış (temas, iş, elle aşama yok) lead'ler; açık
   * işi olan ve temas geçmişi bilinmeyen (eski liste) lead sayılmaz. Açılış `(after, until]`.
   */
  untouchedLeads(after: Date, until: Date): Promise<UntouchedLeadRow[]>;
  /**
   * Canlı gelen (reklam formu ya da form tablosu eşitlemesi), sorumlusu olmayan, açık, test olmayan lead'ler; gerçek
   * oluşma anı `(after, until]`. Excel aktarımı ve elle açılan lead sayılmaz.
   */
  poolLeads(after: Date, until: Date): Promise<PoolLeadRow[]>;
  /** K5: durumu çözülmüş (iş yapıldı / ertelendi, lead'e dokunuldu, kapandı, atandı…) okunmamış uyarıları okundu yapar. */
  resolveStale(now: Date): Promise<number>;
}

/** K1: kuralın ilk çalıştığı an. İlk çağrı `now`'ı kaydeder ve döner; sonrakiler kayıtlı anı döner. */
export interface RuleStarts {
  startedAt(rule: string, now: Date): Promise<Date>;
}

export interface QuietHours {
  /** Başlangıç saati (0–23, dahil). */
  from: number;
  /** Bitiş saati (0–23, hariç); `from`'dan küçükse gece yarısını aşar. */
  to: number;
}

export interface NotificationSweepsDeps {
  source: SweepSource;
  delivery: NotificationDelivery;
  /** Yönetici kullanıcı kimlikleri (yönetici uyarıları ve havuz). */
  managers(): Promise<readonly string[]>;
  clock: Clock;
  ids: IdGenerator;
  logger: Logger;
  hotRepHours: number;
  hotManagerHours: number;
  /** Bu saatler 0 ya da verilmezse o adım kapalıdır. */
  overdueManagerHours?: number;
  untouchedRepHours?: number;
  untouchedManagerHours?: number;
  /** Havuza düşen canlı lead için yöneticilere bildirim. */
  poolLeads?: boolean;
  /** Verilmezse bellek içi (her açılışta yeniden başlar; testler). */
  starts?: RuleStarts;
  /** K6: bu saatlerde push gönderilmez (zil yine yazılır). */
  quietHours?: QuietHours | null;
  timeZone?: string;
}

export class NotificationSweeps {
  private written: Notification[] = [];
  private managerIds: readonly string[] | null = null;
  private readonly starts: RuleStarts;

  constructor(private readonly deps: NotificationSweepsDeps) {
    this.starts = deps.starts ?? new InMemoryRuleStarts();
  }

  /** Bir tur; yazılan bildirim sayısı döner. */
  async run(): Promise<number> {
    const { clock, delivery, logger } = this.deps;
    const now = clock.now();
    this.written = [];
    this.managerIds = null;
    const resolved = await this.deps.source.resolveStale(now).catch((error: unknown) => {
      logger.error("çözülmüş bildirimler kapatılamadı", { error });
      return 0;
    });
    await this.activities(now);
    await this.hotLeads(now);
    await this.untouchedLeads(now);
    await this.poolLeads(now);
    const written = this.written;
    this.written = [];
    const quiet = this.isQuiet(now);
    if (!quiet) await delivery.pushAll(written);
    if (written.length || resolved) logger.info("zamanlı bildirimler", { sent: written.length, resolved, quiet });
    return written.length;
  }

  private ago(now: Date, hours: number): Date {
    return new Date(now.getTime() - hours * HOUR);
  }

  private async activities(now: Date): Promise<void> {
    const { source } = this.deps;
    for (const a of await source.dueActivities(this.ago(now, OVERDUE_AFTER_HOURS), now)) {
      // "Formu tekrar doldurdu" işi açıldığı an vadelidir ve kendi bildirimi vardır; ikinci bir "iş zamanı" gitmez.
      if (a.autoCreated && a.subject === RESUBMIT_SUBJECT) continue;
      await this.write("activity_due", a.userId, a, now, this.activityKey("activity_due", a), this.activityBody(a));
    }
    for (const a of await source.dueActivities(
      this.ago(now, OVERDUE_LOOKBACK_HOURS),
      this.ago(now, OVERDUE_AFTER_HOURS),
    )) {
      await this.write(
        "activity_overdue",
        a.userId,
        a,
        now,
        this.activityKey("activity_overdue", a),
        this.activityBody(a),
      );
    }
    const h = this.deps.overdueManagerHours ?? 0;
    if (h > 0) {
      // Eşik (vade + h) kural başladıktan ve en çok 24 saat önce aşılmış olmalı.
      const since = await this.since("activity_overdue_manager", now, ESCALATION_WINDOW_HOURS);
      for (const a of await source.dueActivities(new Date(since.getTime() - h * HOUR), this.ago(now, h))) {
        await this.escalate(
          "activity_overdue_manager",
          a.userId,
          a,
          now,
          this.activityKey("activity_overdue_manager", a),
          {
            ...this.activityBody(a),
            hours: this.hours(now, a.dueAt),
          },
        );
      }
    }
  }

  private activityKey(type: NotificationType, a: DueActivityRow): string {
    // Biçim `tür:işId:vade`; K5 (resolveStale) iş kimliğini buradan okur.
    return `${type}:${a.activityId}:${a.dueAt.toISOString()}`;
  }

  private activityBody(a: DueActivityRow): Record<string, unknown> {
    return { subject: a.subject, activityType: a.activityType, dueAt: a.dueAt.toISOString() };
  }

  private async hotLeads(now: Date): Promise<void> {
    const { source, hotRepHours, hotManagerHours } = this.deps;
    const floor = this.ago(now, HOT_LOOKBACK_DAYS * 24);
    if (hotRepHours > 0) {
      for (const l of await source.idleHotLeads(floor, this.ago(now, hotRepHours), now)) {
        const key = `hot_untouched:${l.leadId}:${l.lastTouchAt.toISOString()}`;
        await this.write("hot_untouched", l.userId, l, now, key, { hours: this.hours(now, l.lastTouchAt) });
      }
    }
    if (hotManagerHours > 0) {
      for (const l of await source.idleHotLeads(floor, this.ago(now, hotManagerHours), now)) {
        const key = `hot_untouched_manager:${l.leadId}:${l.lastTouchAt.toISOString()}`;
        await this.escalate("hot_untouched_manager", l.userId, l, now, key, { hours: this.hours(now, l.lastTouchAt) });
      }
    }
  }

  private async untouchedLeads(now: Date): Promise<void> {
    const { source } = this.deps;
    const rep = this.deps.untouchedRepHours ?? 0;
    const manager = this.deps.untouchedManagerHours ?? 0;
    if (rep <= 0 && manager <= 0) return;
    // Yalnız kural başladıktan sonra açılan lead'ler: eski kayıtlar için bildirim yağmaz.
    const after = await this.since("lead_untouched", now, UNTOUCHED_LOOKBACK_DAYS * 24);
    if (rep > 0) {
      for (const l of await source.untouchedLeads(after, this.ago(now, rep))) {
        await this.write("lead_untouched", l.userId, l, now, `lead_untouched:${l.leadId}`, {
          hours: this.hours(now, l.createdAt),
        });
      }
    }
    if (manager > 0) {
      for (const l of await source.untouchedLeads(after, this.ago(now, manager))) {
        await this.escalate("lead_untouched_manager", l.userId, l, now, `lead_untouched_manager:${l.leadId}`, {
          hours: this.hours(now, l.createdAt),
        });
      }
    }
  }

  private async poolLeads(now: Date): Promise<void> {
    if (!this.deps.poolLeads) return;
    const after = await this.since("pool_lead", now, POOL_LOOKBACK_HOURS);
    const rows = await this.deps.source.poolLeads(after, now);
    if (!rows.length) return;
    const managers = await this.managers();
    for (const l of rows) {
      for (const m of managers) {
        await this.write("pool_lead", m, l, now, `pool_lead:${l.leadId}`, { source: l.source });
      }
    }
  }

  /** Kural başlangıcı ile geriye bakış sınırının geç olanı (K1). */
  private async since(rule: string, now: Date, lookbackHours: number): Promise<Date> {
    const start = await this.starts.startedAt(rule, now);
    return new Date(Math.max(start.getTime(), now.getTime() - lookbackHours * HOUR));
  }

  /** Yöneticilere: lead'in sahibi hariç; aynı lead için son 24 saatte yönetici uyarısı almış olan atlanır (K2). */
  private async escalate(
    type: NotificationType,
    ownerId: string,
    lead: LeadRef,
    now: Date,
    dedupeKey: string,
    extra: Record<string, unknown>,
  ): Promise<void> {
    const cooldown = this.ago(now, MANAGER_COOLDOWN_HOURS);
    for (const m of await this.managers()) {
      if (m === ownerId) continue;
      const recent = await this.deps.delivery
        .hasRecent(m, lead.leadId, MANAGER_ALERT_TYPES, cooldown)
        .catch(() => false);
      if (recent) continue;
      await this.write(type, m, lead, now, dedupeKey, { ...extra, ownerId });
    }
  }

  private async managers(): Promise<readonly string[]> {
    if (!this.managerIds) {
      this.managerIds = await this.deps.managers().catch((error: unknown) => {
        this.deps.logger.error("yönetici listesi okunamadı", { error });
        return [];
      });
    }
    return this.managerIds;
  }

  private hours(now: Date, from: Date): number {
    return Math.floor((now.getTime() - from.getTime()) / HOUR);
  }

  private isQuiet(now: Date): boolean {
    const q = this.deps.quietHours;
    if (!q || q.from === q.to) return false;
    const hour = Number(
      new Intl.DateTimeFormat("en-GB", {
        hour: "numeric",
        hourCycle: "h23",
        timeZone: this.deps.timeZone ?? DEFAULT_TIME_ZONE,
      }).format(now),
    );
    return q.from < q.to ? hour >= q.from && hour < q.to : hour >= q.from || hour < q.to;
  }

  private async write(
    type: NotificationType,
    userId: string,
    lead: LeadRef,
    now: Date,
    dedupeKey: string,
    extra: Record<string, unknown>,
  ): Promise<void> {
    const { delivery, ids, logger } = this.deps;
    const n: Notification = {
      id: ids.next(),
      userId,
      type,
      leadId: lead.leadId,
      title: `${TITLE[type] ?? type}: ${lead.leadName}`,
      body: JSON.stringify({ leadName: lead.leadName, company: lead.company, country: lead.country, ...extra }),
      createdAt: now,
      readAt: null,
      dedupeKey,
    };
    try {
      if (await delivery.record(n)) this.written.push(n);
    } catch (error) {
      logger.error("zamanlı bildirim yazılamadı", { leadId: lead.leadId, userId, type, error });
    }
  }
}

const TITLE: Partial<Record<NotificationType, string>> = {
  activity_due: "İş zamanı geldi",
  activity_overdue: "Geciken iş",
  activity_overdue_manager: "Görev yapılmadı",
  hot_untouched: "Sıcak lead bekliyor",
  hot_untouched_manager: "Sıcak lead'e dokunulmadı",
  lead_untouched: "Lead'e dokunulmadı",
  lead_untouched_manager: "Lead'e hiç temas edilmedi",
  pool_lead: "Havuza yeni lead düştü",
};

/** `QUIET_HOURS` biçimi "21-08"; boş ya da bozuksa null (kapalı). */
export function parseQuietHours(v: string | undefined): QuietHours | null {
  const m = /^\s*(\d{1,2})\s*-\s*(\d{1,2})\s*$/.exec(v ?? "");
  if (!m) return null;
  const from = Number(m[1]);
  const to = Number(m[2]);
  return from <= 23 && to <= 23 && from !== to ? { from, to } : null;
}

/** Testler ve ayarsız kurulum: ilk çağrının anı (süreç boyunca). */
export class InMemoryRuleStarts implements RuleStarts {
  readonly rules = new Map<string, Date>();
  async startedAt(rule: string, now: Date) {
    const known = this.rules.get(rule);
    if (known) return known;
    this.rules.set(rule, now);
    return now;
  }
}

/** Testler: satırları elle verilen kaynak (pencere süzgecini kendisi uygular). */
export class InMemorySweepSource implements SweepSource {
  activities: DueActivityRow[] = [];
  hot: IdleHotLeadRow[] = [];
  untouched: UntouchedLeadRow[] = [];
  pool: PoolLeadRow[] = [];
  resolveCalls = 0;
  async dueActivities(after: Date, until: Date) {
    return this.activities.filter((a) => a.dueAt > after && a.dueAt <= until);
  }
  async idleHotLeads(after: Date, until: Date) {
    return this.hot.filter((l) => l.lastTouchAt > after && l.lastTouchAt <= until);
  }
  async untouchedLeads(after: Date, until: Date) {
    return this.untouched.filter((l) => l.createdAt > after && l.createdAt <= until);
  }
  async poolLeads(after: Date, until: Date) {
    return this.pool.filter((l) => l.createdAt > after && l.createdAt <= until);
  }
  async resolveStale() {
    this.resolveCalls += 1;
    return 0;
  }
}
