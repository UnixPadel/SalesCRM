/**
 * Push bildiriminin metni. Tarayıcıdaki bildirim arayüz kapalıyken gösterilir, bu yüzden metni sunucu kurar; dil,
 * kişinin o tarayıcıda aboneliği açtığı andaki arayüz dilidir. Zildeki metinler `src/i18n` `notif.*` anahtarlarıdır
 * ve bunlarla aynı cümleleri taşır: birini değiştiren diğerini de değiştirir.
 */
import type { Notification, NotificationType } from "./notifications";

export type PushLang = "tr" | "en" | "ar";
export const isPushLang = (v: unknown): v is PushLang => v === "tr" || v === "en" || v === "ar";

const TEXT: Record<PushLang, Record<NotificationType, string>> = {
  tr: {
    lead_assigned: "Yeni lead atandı: {name}",
    lead_transferred: "Lead size devredildi: {name}",
    form_resubmitted: "{name} formu tekrar doldurdu",
    activity_due: "İş zamanı geldi: {name}",
    activity_overdue: "Geciken iş: {name}",
    hot_untouched: "Sıcak lead bekliyor: {name} · {hours} saattir işlem yok",
    hot_untouched_manager: "Sıcak lead'e {hours} saattir dokunulmadı: {name}",
    activity_overdue_manager: "Görev {hours} saattir yapılmadı: {name}",
    lead_untouched: "Lead'e {hours} saattir dokunulmadı: {name}",
    lead_untouched_manager: "Lead'e {hours} saattir hiç temas edilmedi: {name}",
    pool_lead: "Havuza yeni lead düştü: {name}",
  },
  en: {
    lead_assigned: "New lead assigned: {name}",
    lead_transferred: "A lead was handed over to you: {name}",
    form_resubmitted: "{name} filled in the form again",
    activity_due: "Task due now: {name}",
    activity_overdue: "Overdue task: {name}",
    hot_untouched: "Hot lead waiting: {name} · no action for {hours} h",
    hot_untouched_manager: "Hot lead untouched for {hours} h: {name}",
    activity_overdue_manager: "Task not done for {hours} h: {name}",
    lead_untouched: "Lead untouched for {hours} h: {name}",
    lead_untouched_manager: "No contact with lead for {hours} h: {name}",
    pool_lead: "New lead in the shared pool: {name}",
  },
  ar: {
    lead_assigned: "عميل محتمل جديد مُسند إليك: {name}",
    lead_transferred: "تم تحويل عميل محتمل إليك: {name}",
    form_resubmitted: "أعاد {name} تعبئة النموذج",
    activity_due: "حان موعد مهمة: {name}",
    activity_overdue: "مهمة متأخرة: {name}",
    hot_untouched: "عميل محتمل ساخن بانتظارك: {name} · لا إجراء منذ {hours} ساعة",
    hot_untouched_manager: "عميل محتمل ساخن بلا إجراء منذ {hours} ساعة: {name}",
    activity_overdue_manager: "مهمة لم تُنجز منذ {hours} ساعة: {name}",
    lead_untouched: "عميل محتمل بلا إجراء منذ {hours} ساعة: {name}",
    lead_untouched_manager: "لا تواصل مع العميل المحتمل منذ {hours} ساعة: {name}",
    pool_lead: "عميل محتمل جديد في المجموعة المشتركة: {name}",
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

const text = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");

const SUMMARY: Record<PushLang, string> = {
  tr: "{n} yeni bildirim",
  en: "{n} new notifications",
  ar: "إشعارات جديدة: {n}",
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
  const template = TEXT[lang][n.type];
  const title = template
    ? template.replace("{name}", text(b["leadName"]) || "—").replace("{hours}", text(b["hours"]))
    : n.title;
  const body = [text(b["subject"]), text(b["company"]), text(b["country"])].filter(Boolean).join(" · ");
  return { title, body };
}
