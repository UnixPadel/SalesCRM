/**
 * Kompozisyon kökü: config → veritabanı → repository'ler → use-case'ler → Express router.
 * Yalnız burası somut uygulamaları bir araya getirir; modüller birbirini doğrudan bilmez.
 */
import type { Request, RequestHandler, Router } from "express";
import { openDatabase, type Db } from "../modules/shared/db";
import {
  createLogger,
  loadConfig,
  readSecret,
  systemClock,
  uuidGenerator,
  type AppConfig,
  type Env,
  type Logger,
} from "../modules/shared/kernel";
import {
  ActionLog,
  ActionLogQueries,
  type ActionRecorder,
  LeadNotifier,
  NotificationDelivery,
  NotificationQueries,
  NotificationSweeps,
  NtfyChannels,
  NtfySender,
  type NtfyTransport,
  PushNotifier,
  combinePushSenders,
  parseQuietHours,
  type RuleStarts,
  PushSubscriptions,
  createSalesPipeline,
  type EmailSender,
  type SalesPipeline,
  type TeamDirectory,
  type UserDirectory,
} from "../modules/sales-pipeline/application";
import { createSalesPipelineRouter } from "../modules/sales-pipeline/api";
import { pgSettingsRepository } from "../modules/integration-settings/infrastructure";
import {
  PgUnitOfWork,
  createNtfyTransport,
  createSmtpEmailSender,
  createWebPushTransport,
  cryptoTopicGenerator,
  pgNtfyChannelStore,
  loggingEmailSender,
  pgActionLogStore,
  pgNotificationStore,
  pgPushSubscriptionStore,
  pgSweepSource,
} from "../modules/sales-pipeline/infrastructure";

import { auditMiddleware, markRecorded } from "./auditTrail";
import { createEurRatesStore, type EurRatesStore } from "./eurRates";

export interface SessionLike {
  userId?: string;
  email?: string;
  role?: string;
  /** Kampanya adlarını görebilir (server/roles.mjs CRM_CAMPAIGN_VIEWERS). */
  seesCampaign?: boolean;
  /** İşlem günlüğünü görebilir (server/roles.mjs CRM_LOG_VIEWERS). */
  seesLogs?: boolean;
  /** Mail gönderim raporunu görebilir (server/roles.mjs CRM_MAIL_STATS_VIEWERS; yönetici rolü tek başına yetmez). */
  seesMailStats?: boolean;
}

export interface SalesPipelineApp {
  router: Router;
  /** İşlem günlüğüne doğrudan yazma (giriş / çıkış gibi HTTP ara katmanının görmediği hareketler). */
  actions: ActionRecorder;
  /** `/api` önüne bağlanan denetim izi: her yazma isteği günlüğe bir satır bırakır (auditTrail.ts). */
  audit: RequestHandler;
  pipeline: SalesPipeline;
  notifications: NotificationQueries;
  /** Web Push açık mı (VAPID anahtarları tanımlı). */
  pushEnabled: boolean;
  /** Zamanlı bildirim taraması (iş vadesi, bekleyen lead, havuz); yöneticileri çağıran verir. */
  notificationSweeps(managers: () => Promise<readonly string[]>): NotificationSweeps;
  /** E-posta gönderici (SMTP ya da log); ad-feedback dead-letter raporu da bunu kullanır. */
  email: EmailSender;
  db: Db;
  config: AppConfig;
  logger: Logger;
  /** Faz 7b: kurların kaynağı (ayar → ortam değişkeni → varsayılan); yönetim paneli buradan okur ve yazar. */
  eurRates: EurRatesStore;
  close(): Promise<void>;
}

/**
 * Oturum → Actor. `req.session` mevcut sunucunun auth middleware'i tarafından doldurulur.
 * Roller (README): admin her şeyi görür ve yapar; satışçı kendi + bölgesi; görüntüleyici
 * (muhasebe, fabrika, lojistik, gözlemci) her şeyi görür, hiçbir şeyi değiştiremez; pazarlama aynı, raporlar hariç.
 */
export function actorFromSession(s: SessionLike | undefined) {
  if (!s) return undefined;
  const userId = s.userId || s.email;
  if (!userId) return undefined;
  // Görüntüleyici ve pazarlama (server/roles.mjs): her lead'i görür (isAdmin görünürlüğü), hiçbir şeyi değiştiremez.
  const readOnly = s.role === "viewer" || s.role === "marketing";
  return {
    userId,
    isAdmin: s.role === "admin" || readOnly,
    readOnly,
    seesCampaign: s.seesCampaign === true,
    seesLogs: s.seesLogs === true,
  };
}

export interface BootOptions {
  logger?: Logger;
  memory?: boolean;
  env?: Env;
  /** Kullanıcı rehberi (ad, e-posta); sunucu şirket kullanıcı tablosundan verir. Yoksa e-posta gönderilmez. */
  users?: UserDirectory;
  /** Ekip dizini (Faz 7g): Özet rapor satırları, bölge atamasında pasif kullanıcı. Yoksa süzme yapılmaz. */
  team?: TeamDirectory;
  /** Testler: sahte gönderici. Verilmezse SMTP_HOST varsa SMTP, yoksa yalnız log. */
  email?: EmailSender;
  /** Testler: sahte ntfy göndericisi (gerçek ntfy sunucusuna istek gitmesin). Verilmezse HTTP. */
  ntfyTransport?: NtfyTransport;
  /**
   * Aktif satış ekibi (2026-12-10): tatildekinin lead'i havuza düşünce bunlar haber alır. Sunucu kullanıcı tablosundan
   * (yoksa sabit listeden) verir; verilmezse ekip uyarısı gitmez.
   */
  salesTeam?: () => Promise<readonly string[]>;
}

export async function bootSalesPipeline(opts: BootOptions = {}): Promise<SalesPipelineApp> {
  const env = opts.env ?? process.env;
  const config = loadConfig(env);
  const logger = opts.logger ?? createLogger({ module: "sales-pipeline" });
  const db = await openDatabase(config, { memory: opts.memory ?? false });
  const uow = new PgUnitOfWork(db, uuidGenerator);

  // Bildirimler (Faz 2): LeadCreated → atanan satışçıya uygulama içi + e-posta. Olaylar ayrıca loglanır.
  const email =
    opts.email ??
    (config.smtp.host
      ? createSmtpEmailSender(
          config.smtp,
          { user: readSecret(config.smtp.userSecretName, env), pass: readSecret(config.smtp.passwordSecretName, env) },
          logger,
        )
      : loggingEmailSender(logger));
  const notificationStore = pgNotificationStore(db);
  // Web Push (2026-11-23): VAPID anahtarları varsa her yeni bildirim abone tarayıcılara da gider.
  const notifyLogger = logger.child({ module: "notifications" });
  const pushStore = pgPushSubscriptionStore(db);
  const vapidPrivate = readSecret(config.push.privateKeySecretName, env);
  const pushEnabled = Boolean(config.push.publicKey && vapidPrivate && config.push.subject);
  if (config.push.publicKey && !pushEnabled) {
    logger.warn(
      "web push kapalı: VAPID_PRIVATE_KEY ve VAPID_SUBJECT (ya da SMTP_FROM / https PUBLIC_BASE_URL) gerekli",
    );
  }
  const webPush = pushEnabled
    ? new PushNotifier({
        store: pushStore,
        transport: createWebPushTransport({
          subject: config.push.subject,
          publicKey: config.push.publicKey,
          privateKey: vapidPrivate,
        }),
        logger: notifyLogger,
      })
    : null;
  const pushSubscriptions = new PushSubscriptions({
    store: pushStore,
    clock: systemClock,
    ids: uuidGenerator,
    publicKey: pushEnabled ? config.push.publicKey : "",
  });
  // Telefonda sesli acil uyarı (ntfy, 2026-12-01): kanalını açan kullanıcıya acil bildirimler ntfy'a da gider.
  const ntfyStore = pgNtfyChannelStore(db);
  const ntfySender = config.ntfy.enabled
    ? new NtfySender({
        store: ntfyStore,
        transport:
          opts.ntfyTransport ??
          createNtfyTransport({
            baseUrl: config.ntfy.baseUrl,
            token: readSecret(config.ntfy.tokenSecretName, env) || undefined,
          }),
        clock: systemClock,
        logger: notifyLogger,
        publicBaseUrl: config.publicBaseUrl,
        dailyLimit: config.ntfy.dailyLimit,
        inactiveUserIds: opts.team?.inactiveUserIds ? () => opts.team!.inactiveUserIds!() : undefined,
      })
    : null;
  const ntfyChannels = new NtfyChannels({
    store: ntfyStore,
    topics: cryptoTopicGenerator(),
    clock: systemClock,
    baseUrl: config.ntfy.enabled ? config.ntfy.baseUrl : "",
    sender: ntfySender,
  });
  // Zil asıl kayıttır; Web Push ve ntfy onun anlık kopyalarıdır (biri hata verse de diğeri gider).
  const push = combinePushSenders(webPush, ntfySender);
  const notifier = new LeadNotifier({
    uow,
    notifications: notificationStore,
    push,
    email,
    users: opts.users ?? { findById: async () => undefined },
    clock: systemClock,
    ids: uuidGenerator,
    logger: notifyLogger,
    publicBaseUrl: config.publicBaseUrl,
    salesTeam: opts.salesTeam,
  });
  const notifications = new NotificationQueries(notificationStore, systemClock);
  // Yeni bildirim kuralının ilk çalıştığı an (eski kayıtlar için bildirim yağmasın): ayarlar tablosunda saklanır.
  const settings = pgSettingsRepository(db);
  const ruleStarts: RuleStarts = {
    async startedAt(rule, now) {
      const key = `rule_started.${rule}`;
      const known = await settings.get("notify", key);
      const at = known ? new Date(known.value) : null;
      if (at && !Number.isNaN(at.getTime())) return at;
      await settings.set("notify", key, now.toISOString(), now);
      return now;
    },
  };
  const notificationSweeps = (managers: () => Promise<readonly string[]>) =>
    new NotificationSweeps({
      source: pgSweepSource(db),
      delivery: new NotificationDelivery({ notifications: notificationStore, push, logger: notifyLogger }),
      managers,
      clock: systemClock,
      ids: uuidGenerator,
      logger: notifyLogger,
      overdueManagerHours: config.notify.overdueManagerHours,
      untouchedManagerHours: config.notify.untouchedManagerHours,
      noReplyHours: config.notify.noReplyHours,
      lostFollowUpHours: config.notify.lostFollowUpHours,
      poolLeads: config.notify.poolLeads,
      starts: ruleStarts,
      quietHours: parseQuietHours(config.notify.quietHours),
    });

  const eurRates = createEurRatesStore({
    settings,
    envJson: config.eurRatesJson,
    clock: systemClock,
    logger,
  });

  // İşlem günlüğü: lead use-case'leri işlemle aynı transaction'da yazar; geri kalan yazma istekleri HTTP denetim izi
  // (auditTrail.ts) üzerinden. Yalnız ekleme; Yönetim > Loglar okur.
  const actionStore = pgActionLogStore(db);
  const actions = new ActionLog({
    store: actionStore,
    uow,
    clock: systemClock,
    ids: uuidGenerator,
    logger: logger.child({ module: "action-log" }),
    onRecorded: markRecorded,
  });

  const pipeline = createSalesPipeline({
    uow,
    clock: systemClock,
    ids: uuidGenerator,
    platforms: { enabledProviders: () => config.enabledProviders },
    events: {
      publish: async (events) => {
        events.forEach((e) => logger.debug("domain event", { type: e.type, leadId: e.leadId }));
        await notifier.publish(events);
      },
    },
    logger,
    undoWindowMs: config.undoWindowMinutes * 60_000,
    eurRatesSource: eurRates.current,
    team: opts.team,
    actions,
    policy: { repsEditProducts: config.repsEditProducts, requireNextStep: config.requireNextStep },
    followUpChains: {
      noReplyHours: config.notify.noReplyHours,
      lostFollowUpHours: config.notify.lostFollowUpHours,
    },
    poolAlerts: notifier,
  });
  const router = createSalesPipelineRouter({
    pipeline,
    notifications,
    push: pushSubscriptions,
    ntfy: ntfyChannels,
    actionLog: new ActionLogQueries(actionStore),
    db,
    logger,
    undoWindowMinutes: config.undoWindowMinutes,
    eurRatesSource: eurRates.current,
    policy: { repsEditProducts: config.repsEditProducts, requireNextStep: config.requireNextStep },
    actorOf: (req: Request) => actorFromSession((req as Request & { session?: SessionLike }).session),
  });
  logger.info("sales-pipeline hazır", {
    db: config.databaseUrl ? "postgres" : "pglite",
    providers: config.enabledProviders,
    email: opts.email ? "custom" : config.smtp.host ? "smtp" : "log",
    push: pushEnabled,
    ntfy: config.ntfy.enabled ? config.ntfy.baseUrl : false,
  });
  return {
    router,
    actions,
    audit: auditMiddleware({ actions }),
    pipeline,
    notifications,
    pushEnabled,
    notificationSweeps,
    email,
    db,
    config,
    logger,
    eurRates,
    close: () => db.close(),
  };
}
