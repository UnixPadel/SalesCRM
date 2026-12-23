/**
 * Push bildiriminin metni. Tarayıcıdaki bildirim arayüz kapalıyken gösterilir, bu yüzden metni sunucu kurar; dil,
 * kişinin o tarayıcıda aboneliği açtığı andaki arayüz dilidir. Zildeki metinler `src/i18n` `notif.*` anahtarlarıdır
 * ve bunlarla aynı cümleleri taşır: birini değiştiren diğerini de değiştirir.
 */
import type { Notification, NotificationType } from "./notifications";

export type PushLang = "tr" | "en" | "ar" | "ru";
const PUSH_LANGS: readonly PushLang[] = ["tr", "en", "ar", "ru"];
export const isPushLang = (v: unknown): v is PushLang => PUSH_LANGS.includes(v as PushLang);
/** Saklı dil kodu: tanınmayan ya da boş değer Türkçedir. */
export const pushLangOf = (v: unknown): PushLang => (isPushLang(v) ? v : "tr");

const TEXT: Record<PushLang, Record<NotificationType, string>> = {
  tr: {
    lead_assigned: "Yeni lead atandı: {name}",
    lead_transferred: "Lead size devredildi: {name}",
    form_resubmitted: "{name} formu tekrar doldurdu",
    activity_due: "İş zamanı geldi: {name}",
    activity_overdue: "Geciken iş: {name}",
    hot_untouched: "3 ayda kurulacak lead bekliyor: {name} · {hours} saattir işlem yok",
    hot_untouched_manager: "3 ayda kurulacak lead'e {hours} saattir dokunulmadı: {name}",
    activity_overdue_manager: "Görev {hours} saattir yapılmadı: {name}",
    lead_untouched: "Lead'e {hours} saattir dokunulmadı: {name}",
    lead_untouched_manager: "Lead'e {hours} saattir hiç temas edilmedi: {name}",
    pool_lead: "Havuza yeni lead düştü: {name}",
    lead_no_reply: "Lead'e {hours} saattir dönmediniz: {name}",
    lead_lost_followup: "{name} {hours} gün önce kaybedildi, yeniden iletişime geçin",
    vacation_pool_lead: "Ortak havuzda yeni lead, üstlenebilirsin: {name}",
    vacation_pool_released: "{user} tatile çıktı: {count} lead ortak havuzda",
    vacation_ended: "Tatilin bitti; yeni lead'ler yine sana geliyor",
    pool_distributed: "{user} sana ortak havuzdan {count} lead verdi",
    leads_assigned: "{user} sana {count} lead verdi",
    leads_returned: "Kaybedildi'de 1 yılı dolan {count} lead Yeni lead'e döndü",
  },
  en: {
    lead_assigned: "New lead assigned: {name}",
    lead_transferred: "A lead was handed over to you: {name}",
    form_resubmitted: "{name} filled in the form again",
    activity_due: "Task due now: {name}",
    activity_overdue: "Overdue task: {name}",
    hot_untouched: "Lead installing within 3 months is waiting: {name} · no action for {hours} h",
    hot_untouched_manager: "Lead installing within 3 months untouched for {hours} h: {name}",
    activity_overdue_manager: "Task not done for {hours} h: {name}",
    lead_untouched: "Lead untouched for {hours} h: {name}",
    lead_untouched_manager: "No contact with lead for {hours} h: {name}",
    pool_lead: "New lead in the shared pool: {name}",
    lead_no_reply: "You have not responded to the lead for {hours} h: {name}",
    lead_lost_followup: "{name} was lost {hours} days ago, contact them again",
    vacation_pool_lead: "New lead in the shared pool, you can take it: {name}",
    vacation_pool_released: "{user} is on vacation: {count} leads in the shared pool",
    vacation_ended: "Your vacation has ended; new leads come to you again",
    pool_distributed: "{user} gave you {count} leads from the shared pool",
    leads_assigned: "{user} gave you {count} leads",
    leads_returned: "Back in New lead after 1 year in Lost: {count} leads",
  },
  ar: {
    lead_assigned: "عميل محتمل جديد مُسند إليك: {name}",
    lead_transferred: "تم تحويل عميل محتمل إليك: {name}",
    form_resubmitted: "أعاد {name} تعبئة النموذج",
    activity_due: "حان موعد مهمة: {name}",
    activity_overdue: "مهمة متأخرة: {name}",
    hot_untouched: "عميل محتمل يركّب خلال 3 أشهر بانتظارك: {name} · لا إجراء منذ {hours} ساعة",
    hot_untouched_manager: "عميل محتمل يركّب خلال 3 أشهر بلا إجراء منذ {hours} ساعة: {name}",
    activity_overdue_manager: "مهمة لم تُنجز منذ {hours} ساعة: {name}",
    lead_untouched: "عميل محتمل بلا إجراء منذ {hours} ساعة: {name}",
    lead_untouched_manager: "لا تواصل مع العميل المحتمل منذ {hours} ساعة: {name}",
    pool_lead: "عميل محتمل جديد في المجموعة المشتركة: {name}",
    lead_no_reply: "لم تتواصل مع العميل المحتمل منذ {hours} ساعة: {name}",
    lead_lost_followup: "خُسر {name} منذ {hours} يوم، تواصل معه مرة أخرى",
    vacation_pool_lead: "عميل محتمل جديد في المجموعة المشتركة، يمكنك تولّيه: {name}",
    vacation_pool_released: "{user} في إجازة: {count} عملاء محتملين في المجموعة المشتركة",
    vacation_ended: "انتهت إجازتك؛ العملاء المحتملون الجدد يصلونك مجددًا",
    pool_distributed: "أسند إليك {user} {count} عملاء محتملين من المجموعة المشتركة",
    leads_assigned: "أسند إليك {user} {count} عملاء محتملين",
    leads_returned: "عادوا إلى «عميل محتمل جديد» بعد سنة في «تمت الخسارة»: {count} عملاء محتملين",
  },
  // Rusçada ad sayıya göre çekilir; burada çoğul bloğu yok, sayı "ч" / "дн." kısaltmasıyla ya da iki noktadan sonra yazılır.
  ru: {
    lead_assigned: "Вам назначен новый лид: {name}",
    lead_transferred: "Вам передан лид: {name}",
    form_resubmitted: "Повторная заявка через форму: {name}",
    activity_due: "Пора выполнить задачу: {name}",
    activity_overdue: "Просроченная задача: {name}",
    hot_untouched: "Ждёт лид с установкой в ближайшие 3 месяца: {name} · нет действий {hours} ч",
    hot_untouched_manager: "Лид с установкой в ближайшие 3 месяца без действий {hours} ч: {name}",
    activity_overdue_manager: "Задача не выполнена уже {hours} ч: {name}",
    lead_untouched: "Лид без действий {hours} ч: {name}",
    lead_untouched_manager: "С лидом нет контакта {hours} ч: {name}",
    pool_lead: "Новый лид в общем пуле: {name}",
    lead_no_reply: "Вы не связывались с лидом уже {hours} ч: {name}",
    lead_lost_followup: "{name}: лид проигран {hours} дн. назад, свяжитесь снова",
    vacation_pool_lead: "Новый лид в общем пуле, его можно взять: {name}",
    vacation_pool_released: "{user} в отпуске; лидов в общем пуле: {count}",
    vacation_ended: "Ваш отпуск завершён; новые лиды снова приходят вам",
    pool_distributed: "{user} передал(а) вам лиды из общего пула: {count}",
    leads_assigned: "{user} передал(а) вам лиды: {count}",
    leads_returned: "Через год после проигрыша снова новые; лидов: {count}",
  },
};

/**
 * Dönüş zinciri (`lead_no_reply`): hiç temas yoksa (`none`) satışçıya, temas var ama dönüş yoksa (`contacted`) lead'e
 * göre; süre saat (`h`) ya da gün (`d`). Zildeki karşılıkları `notif.lead_no_reply.*`.
 */
export type NoReplyVariant = "none.h" | "none.d" | "contacted.h" | "contacted.d";
const NO_REPLY: Record<PushLang, Record<NoReplyVariant, string>> = {
  tr: {
    "none.h": "Lead'e {hours} saattir dönmediniz: {name}",
    "none.d": "Lead'e {hours} gündür dönmediniz: {name}",
    "contacted.h": "{name} {hours} saattir dönüş vermedi, tekrar deneyin",
    "contacted.d": "{name} {hours} gündür dönüş vermedi, tekrar deneyin",
  },
  en: {
    "none.h": "You have not responded to the lead for {hours} h: {name}",
    "none.d": "You have not responded to the lead for {hours} days: {name}",
    "contacted.h": "{name} has not replied for {hours} h, try again",
    "contacted.d": "{name} has not replied for {hours} days, try again",
  },
  ar: {
    "none.h": "لم تتواصل مع العميل المحتمل منذ {hours} ساعة: {name}",
    "none.d": "لم تتواصل مع العميل المحتمل منذ {hours} يوم: {name}",
    "contacted.h": "لم يردّ {name} منذ {hours} ساعة، حاول مرة أخرى",
    "contacted.d": "لم يردّ {name} منذ {hours} يوم، حاول مرة أخرى",
  },
  ru: {
    "none.h": "Вы не связывались с лидом уже {hours} ч: {name}",
    "none.d": "Вы не связывались с лидом уже {hours} дн.: {name}",
    "contacted.h": "{name} не отвечает уже {hours} ч, попробуйте ещё раз",
    "contacted.d": "{name} не отвечает уже {hours} дн., попробуйте ещё раз",
  },
};

/** Bildirim gövdesinden dönüş zinciri metninin çeşidi. */
export const noReplyVariant = (body: Record<string, unknown>): NoReplyVariant =>
  `${body["contacted"] === true ? "contacted" : "none"}.${body["unit"] === "d" ? "d" : "h"}`;

const parse = (raw: string): Record<string, unknown> => {
  try {
    const v = JSON.parse(raw) as unknown;
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

const text = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");

const SUMMARY: Record<PushLang, string> = {
  tr: "{n} yeni bildirim",
  en: "{n} new notifications",
  ar: "إشعارات جديدة: {n}",
  ru: "Новых уведомлений: {n}",
};

/** Bir turda aynı kişiye birden fazla bildirim: tek push. Gövde: ilk üç lead'in adı. */
export function pushSummaryText(
  items: readonly Pick<Notification, "body">[],
  lang: PushLang,
): { title: string; body: string } {
  const names = [...new Set(items.map((n) => text(parse(n.body)["leadName"])).filter(Boolean))];
  const body = names.slice(0, 3).join(", ") + (names.length > 3 ? ", …" : "");
  return { title: SUMMARY[lang].replace("{n}", String(items.length)), body };
}

/** Başlık: olayın cümlesi. Gövde: işin konusu, firma, ülke (olanlar). */
export function pushText(
  n: Pick<Notification, "type" | "title" | "body">,
  lang: PushLang,
): { title: string; body: string } {
  const b = parse(n.body);
  const template = n.type === "lead_no_reply" ? NO_REPLY[lang][noReplyVariant(b)] : TEXT[lang][n.type];
  const title = template
    ? template
        .replace("{name}", text(b["leadName"]) || "—")
        .replace("{hours}", text(b["hours"]))
        .replace("{user}", text(b["forName"]) || "—")
        .replace("{count}", text(b["count"]))
    : n.title;
  const body = [text(b["subject"]), text(b["company"]), text(b["country"])].filter(Boolean).join(" · ");
  return { title, body };
}
