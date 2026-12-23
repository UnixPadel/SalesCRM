import { localeOf } from "./lang";

/** "22.12" */
export const DAY_MONTH: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit" };
/** "22.12.2026" */
export const FULL_DATE: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit", year: "numeric" };
/** "22.12 14:30" */
export const DAY_MONTH_TIME: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
};

const made = new WeakMap<Intl.DateTimeFormatOptions, Map<string, Intl.DateTimeFormat>>();

/**
 * Tarihi dilin biçimiyle yazar. `toLocaleDateString` her çağrıda biçimleyiciyi yeniden kurar (yaklaşık 15 kat yavaş);
 * yüzlerce satırlık listede bu hissedilir. Biçimler yukarıdaki sabitlerdir, her biri dil başına bir kez kurulur.
 */
export function formatDate(iso: string, lang: string, options: Intl.DateTimeFormatOptions): string {
  let byLocale = made.get(options);
  if (!byLocale) made.set(options, (byLocale = new Map()));
  const locale = localeOf(lang);
  let f = byLocale.get(locale);
  if (!f) byLocale.set(locale, (f = new Intl.DateTimeFormat(locale, options)));
  const d = new Date(iso);
  // Bozuk tarihte `format` hata atar; `toLocaleDateString` gibi "Invalid Date" yazılsın, sayfa düşmesin.
  return Number.isNaN(d.getTime()) ? String(d) : f.format(d);
}
