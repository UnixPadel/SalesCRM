import { calendarDay, type NextActivity } from "./activity";
import type { ContactSummary } from "./contact";
import { isTerminal, type StageCode } from "./stage";

/**
 * Lead temizliği grupları (2026-12-15, satış süreci "Yeni / Contacted temizliği"): her açık lead tam olarak bir gruba
 * düşer; grup saklanmaz, her okumada hesaplanır. Sıra önceliktir: ilk tutan kural grubu belirler.
 *
 * 1. `new`          — aşama hâlâ Yeni: nitelendir ya da kapat (adım 1).
 * 2. `unreached`    — müşteriden hiç dönüş yok (2B): farklı kanallardan 2 deneme, sonra Kaybedildi ya da bekleyen.
 * 3. `no_next_step` — açık işi yok (2A): tarihli sonraki adım yaz ya da Kaybedildi.
 * 4. `hot`          — kurulum 0–3 ay (2D): aktif takip döngüsü.
 * 5. `parked`       — sonraki adım 30 günden ileri (bekleyen): dönüş tarihinde Bugün'e düşer.
 * 6. `stale`        — son temas 60 günden eski (2C): bir sebeple tek temas.
 * 7. `on_track`     — plana göre gidiyor (2F): dokunma.
 *
 * Kazanılan ve kaybedilen lead grupsuzdur (null). Temas geçmişi bilinmeyen eski kayıt (`legacy`) "ulaşılamadı"
 * sayılmaz; son temas tarihi yoksa oluşturulma tarihi kullanılır.
 */
export const CLEANUP_SEGMENTS = ["new", "unreached", "no_next_step", "hot", "parked", "stale", "on_track"] as const;
export type CleanupSegment = (typeof CLEANUP_SEGMENTS)[number];
export const isCleanupSegment = (v: unknown): v is CleanupSegment =>
  typeof v === "string" && (CLEANUP_SEGMENTS as readonly string[]).includes(v);

export const CLEANUP_RULES = {
  /** Son temas bundan eskiyse "eski ve hareketsiz". */
  staleDays: 60,
  /** Sonraki adım bundan ileriyse "bekleyen". */
  parkedDays: 30,
  /** Bu kadar farklı kanal denendi ve dönüş yoksa kapatma önerilir. */
  closeAfterChannels: 2,
} as const;

/** Temas sayılan kanallar: "ulaşılamadı" için farklı kanal sayısı bunlardan. */
const REACH_CHANNELS = ["call", "whatsapp", "email", "meeting", "other"] as const;

export interface CleanupInfo {
  segment: CleanupSegment;
  /** Grubun gün sayısı: `new` için lead yaşı, diğerleri için son temastan (yoksa oluşturulmadan) bu yana. */
  ageDays: number;
  /** Denenen farklı temas kanalı (ulaşılamayan lead'de anlamlı). */
  channelsTried: number;
  /** Dönüş yok ve en az iki kanal denendi: Kaybedildi ya da bekleyen önerilir. */
  closeSuggested: boolean;
}

export interface CleanupInput {
  currentStage: StageCode;
  createdAt: Date;
  installTimeline: string | null;
  openActivities: number;
  nextActivity: Pick<NextActivity, "dueAt"> | null;
  contact: Pick<ContactSummary, "state" | "replied" | "lastAt" | "channels">;
}

const DAY_MS = 86_400_000;

/** İki an arasındaki takvim günü farkı (saat dilimine göre); negatif olmaz. */
function daysBetween(from: Date, to: Date, timeZone: string): number {
  const a = Date.parse(calendarDay(from, timeZone));
  const b = Date.parse(calendarDay(to, timeZone));
  return Math.max(0, Math.round((b - a) / DAY_MS));
}

export function cleanupInfo(i: CleanupInput, now: Date, timeZone: string): CleanupInfo | null {
  if (isTerminal(i.currentStage)) return null;
  const channelsTried = REACH_CHANNELS.filter((c) => (i.contact.channels[c]?.count ?? 0) > 0).length;
  const unreached = !i.contact.replied && i.contact.state !== "legacy";
  const closeSuggested = unreached && channelsTried >= CLEANUP_RULES.closeAfterChannels;
  const sinceContact = daysBetween(i.contact.lastAt ?? i.createdAt, now, timeZone);
  const base = { channelsTried, closeSuggested };

  if (i.currentStage === "NEW") {
    return { segment: "new", ageDays: daysBetween(i.createdAt, now, timeZone), ...base };
  }
  const segment: CleanupSegment = unreached
    ? "unreached"
    : i.openActivities === 0
      ? "no_next_step"
      : i.installTimeline === "m0_3"
        ? "hot"
        : i.nextActivity && daysBetween(now, i.nextActivity.dueAt, timeZone) > CLEANUP_RULES.parkedDays
          ? "parked"
          : sinceContact > CLEANUP_RULES.staleDays
            ? "stale"
            : "on_track";
  return { segment, ageDays: sinceContact, ...base };
}
