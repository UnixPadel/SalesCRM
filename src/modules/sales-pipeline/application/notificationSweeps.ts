/**
 * Zamana bağlı bildirimler (2026-11-23; genişleme 2026-11-30; dönüş zinciri 2026-12-01). Olaydan doğmazlar;
 * zamanlayıcı birkaç dakikada bir tarar:
 *
 *   - `activity_due`      planlı işin saati geldi (son 24 saatte vadesi dolan açık iş) → lead'in sorumlusuna.
 *   - `activity_overdue`  iş 24 saattir yapılmadı (vadesi 24–72 saat önce dolmuş) → sorumluya ikinci kez.
 *   - `activity_overdue_manager`  iş `overdueManagerHours` (48) saattir yapılmadı → yöneticilere.
 *   - `lead_no_reply`     lead dönüş vermedi: açılışından `noReplyHours` (2 s, 4 s, 3, 7, 14, 30, 90, 180 gün)
 *                         eşiklerinde → sorumluya. Yeni adım aynı lead'in önceki zincir bildiriminin yerine geçer.
 *   - `lead_lost_followup`  Kaybedildi'ye taşınan lead'in zinciri: taşındığından `lostFollowUpHours` (3, 7, 14, 30, 60,
 *                         90 gün; 90 son adım) sonra → sorumluya "yeniden iletişime geçin". Lead yeniden açılınca biter.
 *   - `lead_untouched_manager`  açılışından `untouchedManagerHours` (24) saat sonra satışçı hiç temas kurmadı →
 *                         yöneticilere.
 *   - `pool_lead`         canlı gelen lead ülke kuralı olmadığı için havuza düştü → yöneticilere.
 *
 * Eski türler (`hot_untouched`, `hot_untouched_manager`, `lead_untouched`) artık yazılmaz; eski satırlar görünsün ve
 * K5 onları kapatsın diye tür listesinde kalır.
 *
 * "Dönüş": temas sonucu Müşteri dönüş yaptı / Olumsuz / Anlaşma ya da "Müşteri cevap verdi" işareti (`isReply`).
 * "Temas": temas kaydı, tamamlanan iş ya da elle aşama değişikliği; açık planlı iş temas sayılmaz. Süre takvim
 * saatidir (hafta sonu ve gece dahil).
 *
 * Kalabalığı önleyen kurallar:
 *   - Her bildirim bir anahtarla yazılır (iş + vade, lead + eşik, lead): aynı durum için kişi bir kez uyarılır.
 *   - K1: yeni kurallar ilk çalıştıkları anı kaydeder (`RuleStarts`); eşiği o andan önce aşılmış kayıtlar için
 *     bildirim yazılmaz. Pencereler ayrıca geriye doğru sınırlıdır (sunucu uzun süre kapalı kaldıysa da eski
 *     kayıtlar için bildirim yağmaz; dönüş zincirinde yalnız güncel adım gider).
 *   - K2: bir yönetici aynı lead için 24 saatte en çok bir uyarı alır (`MANAGER_ALERT_TYPES`); lead'in sahibi
 *     yöneticiyse kendi lead'i için yönetici uyarısı almaz (sorumlu olarak zaten uyarıldı).
 *   - K3: zincir adımından önceki `RECENT_CONTACT_HOURS` (2) saat içinde ya da sonrasında temas kaydedildiyse o adım
 *     atlanır (satışçı zaten denedi).
 *   - K4: bir turda yazılanlar sonunda kişi başına tek push ile gider (birden fazlaysa özet).
 *   - K5: durumu çözülmüş okunmamış uyarılar her turda okundu sayılır (`SweepSource.resolveStale`).
 *   - K6: `quietHours` içinde zile yazılır, push gönderilmez.
 *   - K7: zincirde yeni adım yazılınca kişinin aynı lead için önceki `lead_no_reply` satırları silinir; kutuda lead
 *     başına tek hatırlatma durur. Eşik yalnız ileri gittiği için silinen adım yeniden yazılmaz.
 *   - K8 (2026-12-07): açık planlı işi olan lead'e zincir adımı yazılmaz; satışçının seçtiği tarih zincirin yerine
 *     geçer, o gün `activity_due` gider. İş tamamlanınca zincir kendi takvimiyle sürer (geçen adımları K3 atlar).
 *     Kaynak bu lead'leri hiç döndürmez (`SweepSource.noReplyLeads` / `lostLeads`).
 */
import type { Clock, IdGenerator, Logger } from "../../shared/kernel";
import { DEFAULT_TIME_ZONE, normalizeSteps } from "../domain";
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
/** Dönüş zinciri: lead'in açılışından bu kadar saat sonra (2 s, 4 s, 3, 7, 14, 30, 90, 180 gün). */
export const NO_REPLY_STEPS_HOURS: readonly number[] = [2, 4, 72, 168, 336, 720, 2160, 4320];
/** Kaybedildi zinciri: taşındıktan bu kadar saat sonra (3, 7, 14, 30, 60, 90 gün); son adım zincirin sonudur. */
export const LOST_FOLLOW_UP_STEPS_HOURS: readonly number[] = [72, 168, 336, 720, 1440, 2160];
/** K3: zincir adımından önceki bu kadar saat içinde temas kaydedildiyse adım atlanır. */
export const RECENT_CONTACT_HOURS = 2;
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

export interface UntouchedLeadRow extends LeadRef {
  userId: string;
  createdAt: Date;
}

export interface NoReplyLeadRow extends LeadRef {
  userId: string;
  createdAt: Date;
  /** Son temas (temas kaydı ya da tamamlanan iş); hiç yoksa null. */
  lastContactAt: Date | null;
}

export interface LostLeadRow extends LeadRef {
  userId: string;
  /** Kaybedildi'ye son geçiş. */
  lostAt: Date;
  lastContactAt: Date | null;
}

export interface PoolLeadRow extends LeadRef {
  source: string;
  createdAt: Date;
}

export interface SweepSource {
  /** Açık (bitmemiş) işler: vade `(after, until]`; lead açık aşamada, sorumlusu var, test değil. */
  dueActivities(after: Date, until: Date): Promise<DueActivityRow[]>;
  /**
   * Açık, sorumlusu olan, test olmayan ve hiç temas edilmemiş (temas kaydı, tamamlanan iş, elle aşama yok) lead'ler;
   * açık planlı iş temas sayılmaz, temas geçmişi bilinmeyen (eski liste) lead sayılmaz. Açılış `(after, until]`.
   */
  untouchedLeads(after: Date, until: Date): Promise<UntouchedLeadRow[]>;
  /**
   * Açık, sorumlusu olan, test olmayan, temas geçmişi bilinen ve henüz dönüş vermemiş (`isReply` olan tamamlanmış
   * temas yok) lead'ler; açılış `(after, until]`.
   */
  noReplyLeads(after: Date, until: Date): Promise<NoReplyLeadRow[]>;
  /** Kaybedildi'de, sorumlusu olan, test olmayan lead'ler; Kaybedildi'ye son geçiş `(after, until]`. */
  lostLeads(after: Date, until: Date): Promise<LostLeadRow[]>;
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
  /** Bu saatler 0 ya da verilmezse o adım kapalıdır. */
  overdueManagerHours?: number;
  untouchedManagerHours?: number;
  /** Dönüş zinciri eşikleri (saat); boş ya da verilmezse zincir kapalı. */
  noReplyHours?: readonly number[];
  /** Kaybedildi zinciri eşikleri (saat); boş ya da verilmezse kapalı. */
  lostFollowUpHours?: readonly number[];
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
    await this.noReply(now);
    await this.lostFollowUp(now);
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

  /** Dönüş zinciri: lead'in geçtiği son eşik; dönüş yoksa ve yakın zamanda temas edilmediyse sorumluya. */
  private async noReply(now: Date): Promise<void> {
    const chain = await this.chain("lead_no_reply", this.deps.noReplyHours, now);
    if (!chain) return;
    for (const l of await this.deps.source.noReplyLeads(chain.after, chain.until)) {
      const step = chain.step(l.createdAt, l.lastContactAt);
      if (step === undefined) continue;
      const days = step >= 24 && step % 24 === 0;
      await this.writeStep("lead_no_reply", l, now, `lead_no_reply:${l.leadId}:${step}`, {
        step,
        hours: days ? step / 24 : step,
        unit: days ? "d" : "h",
        contacted: l.lastContactAt !== null,
      });
    }
  }

  /** Kaybedildi zinciri (2026-12-03): taşındığı andan sayılır; lead yeniden kaybedilirse zincir baştan başlar. */
  private async lostFollowUp(now: Date): Promise<void> {
    const chain = await this.chain("lead_lost_followup", this.deps.lostFollowUpHours, now);
    if (!chain) return;
    for (const l of await this.deps.source.lostLeads(chain.after, chain.until)) {
      const step = chain.step(l.lostAt, l.lastContactAt);
      if (step === undefined) continue;
      await this.writeStep(
        "lead_lost_followup",
        l,
        now,
        `lead_lost_followup:${l.leadId}:${l.lostAt.getTime()}:${step}`,
        { step, hours: Math.floor(step / 24), unit: "d", lostAt: l.lostAt.toISOString() },
      );
    }
  }

  /**
   * Hatırlatma zincirinin tarama penceresi ve güncel adımı; eşik yoksa null. K1: eşik kural başladıktan sonra aşılmış
   * olmalı; son adım ayrıca en çok 24 saat gecikmeyle gider. K3: adımdan önceki 2 saatte ya da sonrasında temas
   * edildiyse satışçı zaten denedi, adım atlanır.
   */
  private async chain(rule: NotificationType, hours: readonly number[] | undefined, now: Date) {
    const steps = normalizeSteps(hours);
    const first = steps[0];
    const last = steps.at(-1);
    if (first === undefined || last === undefined) return null;
    const start = await this.starts.startedAt(rule, now);
    return {
      after: new Date(Math.max(start.getTime() - last * HOUR, now.getTime() - (last + ESCALATION_WINDOW_HOURS) * HOUR)),
      until: this.ago(now, first),
      step(from: Date, lastContactAt: Date | null): number | undefined {
        const age = now.getTime() - from.getTime();
        const step = steps.filter((h) => h * HOUR <= age).at(-1);
        if (step === undefined) return undefined;
        const milestone = from.getTime() + step * HOUR;
        if (milestone <= start.getTime()) return undefined;
        if (lastContactAt && lastContactAt.getTime() > milestone - RECENT_CONTACT_HOURS * HOUR) return undefined;
        return step;
      },
    };
  }

  /** Zincir adımını sorumluya yazar; K7: yeni adım öncekinin yerine geçer. */
  private async writeStep(
    type: NotificationType,
    lead: LeadRef & { userId: string },
    now: Date,
    dedupeKey: string,
    extra: Record<string, unknown>,
  ): Promise<void> {
    const n = await this.write(type, lead.userId, lead, now, dedupeKey, extra);
    if (!n) return;
    await this.deps.delivery.supersede(n).catch((error: unknown) => {
      this.deps.logger.error("önceki hatırlatma silinemedi", { leadId: lead.leadId, error });
    });
  }

  private async untouchedLeads(now: Date): Promise<void> {
    const h = this.deps.untouchedManagerHours ?? 0;
    if (h <= 0) return;
    // Eşik (açılış + h) kural başladıktan ve en çok 24 saat önce aşılmış olmalı.
    const since = await this.since("lead_untouched_manager", now, ESCALATION_WINDOW_HOURS);
    for (const l of await this.deps.source.untouchedLeads(new Date(since.getTime() - h * HOUR), this.ago(now, h))) {
      await this.escalate("lead_untouched_manager", l.userId, l, now, `lead_untouched_manager:${l.leadId}`, {
        hours: this.hours(now, l.createdAt),
      });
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
  ): Promise<Notification | null> {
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
      if (await delivery.record(n)) {
        this.written.push(n);
        return n;
      }
    } catch (error) {
      logger.error("zamanlı bildirim yazılamadı", { leadId: lead.leadId, userId, type, error });
    }
    return null;
  }
}

const TITLE: Partial<Record<NotificationType, string>> = {
  activity_due: "İş zamanı geldi",
  activity_overdue: "Geciken iş",
  activity_overdue_manager: "Görev yapılmadı",
  hot_untouched: "3 ayda kurulacak lead bekliyor",
  hot_untouched_manager: "3 ayda kurulacak lead'e dokunulmadı",
  lead_untouched: "Lead'e dokunulmadı",
  lead_untouched_manager: "Lead'e hiç temas edilmedi",
  pool_lead: "Havuza yeni lead düştü",
  lead_no_reply: "Lead dönüş vermedi",
  lead_lost_followup: "Kaybedilen lead'le yeniden iletişime geçin",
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
  untouched: UntouchedLeadRow[] = [];
  noReply: NoReplyLeadRow[] = [];
  lost: LostLeadRow[] = [];
  pool: PoolLeadRow[] = [];
  resolveCalls = 0;
  async dueActivities(after: Date, until: Date) {
    return this.activities.filter((a) => a.dueAt > after && a.dueAt <= until);
  }
  async untouchedLeads(after: Date, until: Date) {
    return this.untouched.filter((l) => l.createdAt > after && l.createdAt <= until);
  }
  async noReplyLeads(after: Date, until: Date) {
    return this.noReply.filter((l) => l.createdAt > after && l.createdAt <= until);
  }
  async lostLeads(after: Date, until: Date) {
    return this.lost.filter((l) => l.lostAt > after && l.lostAt <= until);
  }
  async poolLeads(after: Date, until: Date) {
    return this.pool.filter((l) => l.createdAt > after && l.createdAt <= until);
  }
  async resolveStale() {
    this.resolveCalls += 1;
    return 0;
  }
}
