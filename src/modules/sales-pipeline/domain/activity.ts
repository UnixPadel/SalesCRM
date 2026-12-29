import { RuleError, err, ok, type Result } from "../../shared/kernel";
import type { FollowUp } from "./followUpChain";
import type { CustomerStatus } from "./leadProfile";
import { isTerminal, type StageCode } from "./stage";

/**
 * Aktivite: lead üzerinde yapılacak iş (satış panosu, Faz 6a). Saf kurallar burada; tarih hesapları
 * saat dilimine göre yapılır çünkü "bugün" ve "09:00" satışçının takvimine göredir, sunucununkine değil.
 */
export const ACTIVITY_TYPES = ["call", "email", "whatsapp", "meeting", "proposal_sent", "site_visit", "other"] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];
export const isActivityType = (v: unknown): v is ActivityType =>
  typeof v === "string" && (ACTIVITY_TYPES as readonly string[]).includes(v);

/**
 * Temas kanalları (Faz 7g, ADR-0014): "Temas kaydet" diyaloğunda görünen beş tür. `call` GSM aramasıdır,
 * WhatsApp araması `whatsapp` kanalıdır. `proposal_sent` ve `site_visit` yalnız o türde planlı iş tamamlanırken çıkar.
 */
export const CONTACT_CHANNELS = [
  "call",
  "whatsapp",
  "email",
  "meeting",
  "other",
] as const satisfies readonly ActivityType[];
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];

/** Temas sonucu (Excel TEMAS GEÇMİŞİ "Görüşme Sonucu"), Excel sırasıyla; ekranda `OUTCOME_DISPLAY_ORDER`. */
export const ACTIVITY_OUTCOMES = [
  "reply_received",
  "awaiting_reply",
  "proposal_sent",
  "follow_up",
  "negative",
  "agreed",
] as const;
export type ActivityOutcome = (typeof ACTIVITY_OUTCOMES)[number];
export const isActivityOutcome = (v: unknown): v is ActivityOutcome =>
  typeof v === "string" && (ACTIVITY_OUTCOMES as readonly string[]).includes(v);

/** Ekrandaki sıra: en sık kullanılan önce. */
export const OUTCOME_DISPLAY_ORDER: readonly ActivityOutcome[] = [
  "awaiting_reply",
  "reply_received",
  "follow_up",
  "proposal_sent",
  "negative",
  "agreed",
];

/** Kendi başına dönüş sayılan sonuçlar; Takip edilecek ve Teklif gönderildi yalnız "Müşteri cevap verdi" ile. */
export const REPLY_OUTCOMES: readonly ActivityOutcome[] = ["reply_received", "negative", "agreed"];
export const isReply = (o: ActivityOutcome | null, customerReplied: boolean): boolean =>
  customerReplied || (o !== null && REPLY_OUTCOMES.includes(o));

export interface Activity {
  id: string;
  leadId: string;
  type: ActivityType;
  subject: string;
  dueAt: Date;
  /** null = açık (yapılmadı). */
  doneAt: Date | null;
  notes: string;
  /** Sistem açtı (ör. teklif takibi). */
  autoCreated: boolean;
  /** Otomatik aktiviteyi açan aşama değişikliği; geri al bu kimlikle siler. */
  createdByChangeId: string | null;
  createdByUserId: string | null;
  /** Eski panodan taşınan aktivitenin kimliği; yalnız taşıma betiği doldurur. */
  legacyId: string | null;
  /** Temas sonucu (Faz 7g); yalnız tamamlanmış satırda dolu olabilir. */
  outcome: ActivityOutcome | null;
  /** "Müşteri cevap verdi" işareti; yalnız Takip edilecek ve Teklif gönderildi sonucunda. */
  customerReplied: boolean;
  /** Görüşme notu (planlama notu `notes`'ta kalır). */
  resultNote: string;
  /** Teması kaydeden ("Kaydeden"); planlayan `createdByUserId`. */
  doneByUserId: string | null;
  /** Temas zamanı tahmini (Excel aktarımı); ekranda "≈". */
  dateEstimated: boolean;
  /** Bu satırı açan ya da tamamlayan temas kaydı (`contact_logs`). */
  logId: string | null;
  /** Bu satır o temas kaydının "sonraki takip"i. */
  nextOfLogId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Temas kaydı (`contact_logs`, Faz 7g): tek "Temas kaydet" işleminin geri alma bilgisi. Rol sütunu yoktur;
 * rol bağlardan çıkar (`completedActivityId` = tamamlanan plan; `activities.log_id` = bu kaydın eklediği ya da
 * tamamladığı satır; `activities.next_of_log_id` = bu kaydın sonraki takibi).
 */
export interface ContactLog {
  id: string;
  leadId: string;
  actorUserId: string;
  /** Geri alma penceresi buradan sayılır. */
  createdAt: Date;
  completedActivityId: string | null;
  /** Tamamlanan planın önceki türü ve konusu; geri almada geri yazılır. */
  prevType: ActivityType | null;
  prevSubject: string | null;
  statusChanged: boolean;
  /** Kayıttan önceki ve sonraki müşteri durumu; geri almada `statusBefore` geri yazılır. */
  statusBefore: CustomerStatus | null;
  statusAfter: CustomerStatus | null;
  /** Aynı işlemdeki `ChangeLeadStage` değişikliğinin change_id'si. */
  stageChangeId: string | null;
  /** Havuz lead'i bu kayıtla kaydedene atandı. */
  assignedOnLog: boolean;
}

/** Yeni satırların temas alanları: plan (açık aktivite) için hepsi boş. */
export const NO_CONTACT_FIELDS: Pick<
  Activity,
  "outcome" | "customerReplied" | "resultNote" | "doneByUserId" | "dateEstimated" | "logId" | "nextOfLogId"
> = {
  outcome: null,
  customerReplied: false,
  resultNote: "",
  doneByUserId: null,
  dateEstimated: false,
  logId: null,
  nextOfLogId: null,
};

export const isOpenActivity = (a: Pick<Activity, "doneAt">): boolean => a.doneAt === null;

export const DEFAULT_TIME_ZONE = "Europe/Istanbul";

export const DEFAULT_SUBJECTS: Record<ActivityType, string> = {
  call: "Arama",
  email: "E-posta",
  whatsapp: "WhatsApp",
  meeting: "Toplantı",
  proposal_sent: "Teklif gönderimi",
  site_visit: "Saha ziyareti",
  other: "Temas",
};

/** "Sonraki takip" satırının konusu (temas kaydı ve Excel aktarımındaki takip tohumu). */
export const FOLLOW_UP_SUBJECTS: Record<ActivityType, string> = {
  call: "Takip araması",
  whatsapp: "WhatsApp takibi",
  email: "E-posta takibi",
  meeting: "Toplantı",
  other: "Takip",
  proposal_sent: "Teklif takibi",
  site_visit: "Saha ziyareti",
};

// Biçimleyiciyi kurmak pahalı, kullanmak ucuz: saat dilimi başına bir kez kurulur (liste lead başına birkaç kez çağırır).
const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** Takvim günü, YYYY-MM-DD, verilen saat diliminde. */
export function calendarDay(d: Date, timeZone: string = DEFAULT_TIME_ZONE): string {
  let format = dayFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    dayFormats.set(timeZone, format);
  }
  return format.format(d);
}

function tzOffsetMs(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const wall = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return wall - at.getTime();
}

/** `base`in saat dilimindeki takvim gününden `daysAhead` gün sonra, yerel saat `hour`:00. */
export function atLocalHour(base: Date, daysAhead: number, hour: number, timeZone: string = DEFAULT_TIME_ZONE): Date {
  const [y, m, d] = calendarDay(base, timeZone).split("-").map(Number) as [number, number, number];
  const wall = new Date(Date.UTC(y, m - 1, d + daysAhead, hour));
  return new Date(wall.getTime() - tzOffsetMs(wall, timeZone));
}

export type ActivityBucket = "overdue" | "today" | "upcoming";

/** "Bugün" sayfasının üç kümesi; takvim gününe göre, saate değil. */
export function bucketOf(dueAt: Date, now: Date, timeZone: string = DEFAULT_TIME_ZONE): ActivityBucket {
  const due = calendarDay(dueAt, timeZone);
  const today = calendarDay(now, timeZone);
  return due < today ? "overdue" : due === today ? "today" : "upcoming";
}

/**
 * "Bugün" sayfası ve menü rozeti (2026-12-17): Kaybedildi'deki lead'in hiçbir açık işi listelenmez, kaybedildikten
 * sonra planlanan da. İş silinmez; lead açık aşamaya dönerse yeniden görünür. Listedeki "Sonraki adım" ve bildirimler
 * ayrı kuraldır (`activeTasks`): onlar Kaybedildi'den sonra planlanan işi gösterir.
 */
export const showsOnToday = (stage: StageCode): boolean => stage !== "LOST";

export interface NextActivity {
  id: string;
  type: ActivityType;
  subject: string;
  dueAt: Date;
}

export interface ActivitySummary {
  openActivities: number;
  /** En yakın vadeli açık aktivite. */
  nextActivity: NextActivity | null;
  /**
   * Zincirdeki sonraki hatırlatma (2026-12-07); yalnız açık planlı iş yokken dolu (iş varken zincir durur, sonraki
   * adım işin kendisidir).
   */
  followUp: FollowUp | null;
  rotting: boolean;
}

/**
 * Kural 1: açık aşamadaki lead'in bitmemiş aktivitesi ve sıradaki zincir hatırlatması yoksa takipsizdir. Terminal
 * aşama takipsiz sayılmaz.
 */
export const isRotting = (stage: StageCode, openActivities: number, hasFollowUp = false): boolean =>
  !isTerminal(stage) && openActivities === 0 && !hasFollowUp;

export function summarizeActivities(
  stage: StageCode,
  activities: readonly Activity[],
  followUp: FollowUp | null = null,
): ActivitySummary {
  const open = activities.filter(isOpenActivity).sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
  const next = open[0];
  const chain = open.length ? null : followUp;
  return {
    openActivities: open.length,
    nextActivity: next ? { id: next.id, type: next.type, subject: next.subject, dueAt: next.dueAt } : null,
    followUp: chain,
    rotting: isRotting(stage, open.length, chain !== null),
  };
}

export interface ActivityDraftInput {
  type: unknown;
  subject?: string | null | undefined;
  dueAt: Date | null | undefined;
  notes?: string | null | undefined;
}

export interface ActivityDraft {
  type: ActivityType;
  subject: string;
  dueAt: Date;
  notes: string;
}

/** Girdi doğrulama: tür listede, tarih geçerli; konu boşsa türün varsayılanı. */
export function validateActivity(input: ActivityDraftInput): Result<ActivityDraft, RuleError> {
  if (!isActivityType(input.type)) {
    return err(new RuleError("activity.type_unknown", "Bilinmeyen aktivite türü.", { type: input.type }));
  }
  const dueAt = input.dueAt;
  if (!(dueAt instanceof Date) || Number.isNaN(dueAt.getTime())) {
    return err(new RuleError("activity.due_required", "Aktivite için tarih seçin.", {}));
  }
  const subject = String(input.subject ?? "")
    .trim()
    .slice(0, 200);
  return ok({
    type: input.type,
    subject: subject || DEFAULT_SUBJECTS[input.type],
    dueAt,
    notes: String(input.notes ?? "")
      .trim()
      .slice(0, 4000),
  });
}
