/**
 * Satışçı tatili (2026-12-10). Tatildeki kişi bölge kuralıyla gelecek yeni lead'i almaz: lead ortak havuza düşer,
 * ekip haber alır, ilk üstlenen sahibi olur. Tatil ya belirli bir günün sonuna kadar (dahil) ya da kapatılana kadar
 * sürer. Günler satış ekibinin takvimine göre YYYY-MM-DD'dir; karşılaştırma metin sırasıyla yapılır.
 */
import { RuleError, err, ok, type Result } from "../../shared/kernel";

export interface Vacation {
  userId: string;
  /** Tatilin son günü (dahil); null = kapatılana kadar. */
  endsOn: string | null;
  startedAt: Date;
  /** Tatili açan kişi (kendisi ya da yönetici). */
  setBy: string;
  updatedAt: Date;
}

/** Tatil en çok bu kadar gün ileriye tarihlenebilir. */
export const VACATION_MAX_DAYS = 365;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Takvim günü + n gün (YYYY-MM-DD). */
export function shiftDay(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const isRealDay = (v: string): boolean => DAY_RE.test(v) && shiftDay(v, 0) === v;

/** Bugün (dahil) tatil sürüyor mu. */
export const isVacationActive = (v: Pick<Vacation, "endsOn">, today: string): boolean =>
  v.endsOn === null || v.endsOn >= today;

/**
 * Bitiş günü: null (kapatılana kadar) ya da bugün ile bugün + 365 arasında gerçek bir gün. Boş metin null sayılır.
 */
export function parseVacationEnd(raw: unknown, today: string): Result<string | null, RuleError> {
  if (raw === null || raw === undefined || raw === "") return ok(null);
  if (typeof raw !== "string" || !isRealDay(raw.trim())) {
    return err(new RuleError("vacation.invalid_date", "Tatil bitiş tarihi geçersiz.", { endsOn: raw }));
  }
  const day = raw.trim();
  if (day < today) {
    return err(new RuleError("vacation.date_past", "Tatil bitiş tarihi bugünden önce olamaz.", { endsOn: day }));
  }
  if (day > shiftDay(today, VACATION_MAX_DAYS)) {
    return err(
      new RuleError("vacation.date_too_far", `Tatil en çok ${VACATION_MAX_DAYS} gün sonrasına kadar açılabilir.`, {
        endsOn: day,
      }),
    );
  }
  return ok(day);
}
