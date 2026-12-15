/**
 * Rusça sayı uyumu (ICU çoğul blokları). Rusçada dört kategori vardır: one (1, 21, 31… ama 11 değil),
 * few (2–4, 22–24…), many (0, 5–20, 25–30…), other (kesirli sayılar). Sık geçen adlar burada bir kez yazılır.
 */
const forms = (v: string, one: string, few: string, many: string, other = few) =>
  `{${v}, plural, one {# ${one}} few {# ${few}} many {# ${many}} other {# ${other}}}`;

export const LEADS = forms("n", "лид", "лида", "лидов");
export const OPEN_LEADS = forms("n", "открытый лид", "открытых лида", "открытых лидов");
export const DAYS = forms("n", "день", "дня", "дней");
export const MONTHS = forms("n", "месяц", "месяца", "месяцев");
export const MINUTES = forms("n", "минута", "минуты", "минут");
export const COURTS = forms("n", "корт", "корта", "кортов");
