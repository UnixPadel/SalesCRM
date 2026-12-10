/**
 * Satışçı tatili (2026-12-10): istemci tarafı. Oturumdaki kişinin tatili ve bugün tatilde olanlar tek yerde tutulur;
 * menü, üstteki şerit ve "tatilde" etiketleri buradan okur. Açılışta, pencere odağında ve 5 dakikada bir yenilenir;
 * değişiklik yapan her çağrı sonra yeniler.
 */
import { useCallback, useSyncExternalStore } from "react";
import { useLang } from "../i18n";
import type { VacationBody, VacationListDto, VacationStatusDto } from "../modules/sales-pipeline/api/dto";
import { call } from "./api";

export const vacationApi = {
  me: () => call<VacationStatusDto>("GET", "/vacation/me"),
  start: (body: VacationBody) => call<VacationStatusDto>("PUT", "/vacation/me", body),
  end: () => call<VacationStatusDto>("DELETE", "/vacation/me"),
  list: () => call<VacationListDto>("GET", "/vacations"),
  statusFor: (userId: string) => call<VacationStatusDto>("GET", `/vacations/${encodeURIComponent(userId)}`),
  startFor: (userId: string, body: VacationBody) =>
    call<VacationStatusDto>("PUT", `/vacations/${encodeURIComponent(userId)}`, body),
  endFor: (userId: string) => call<VacationStatusDto>("DELETE", `/vacations/${encodeURIComponent(userId)}`),
};

export interface VacationState {
  /** Oturumdaki kişinin tatili; okunamadıysa null. */
  mine: VacationStatusDto | null;
  /** Bugün tatilde olanlar: kimlik → son gün (null = kapatılana kadar). */
  away: ReadonlyMap<string, string | null>;
}

let state: VacationState = { mine: null, away: new Map() };
const listeners = new Set<() => void>();
const set = (next: Partial<VacationState>) => {
  state = { ...state, ...next };
  for (const f of listeners) f();
};

/** Sunucudan yeniden okur (hata yutulur: etiket ve şerit görünmez, uygulama çalışmaya devam eder). */
export async function refreshVacations(): Promise<void> {
  const [mine, list] = await Promise.all([vacationApi.me().catch(() => null), vacationApi.list().catch(() => null)]);
  set({
    ...(mine ? { mine } : {}),
    ...(list ? { away: new Map(list.items.map((v) => [v.userId, v.endsOn])) } : {}),
  });
}

/** Değişiklik çağrısının yanıtı: kendi durumu hemen güncellenir, liste arkadan yenilenir. */
export function applyMine(next: VacationStatusDto): void {
  set({ mine: next });
  void refreshVacations();
}

/** Çıkışta temizlenir. */
export function resetVacations(): void {
  set({ mine: null, away: new Map() });
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

export function useVacations(): VacationState {
  return useSyncExternalStore(subscribe, () => state);
}

/** "Ayşe (tatilde)" gibi etiket için: kişi tatildeyse çevrilmiş ek, değilse boş. */
export function useAwayLabel() {
  const { t } = useLang();
  const { away } = useVacations();
  return useCallback(
    (userId: string | null | undefined, name: string): string =>
      userId && away.has(userId) ? t("vacation.nameAway", { name }) : name,
    [away, t],
  );
}

/** Satış ekibinin takvimindeki bugün (YYYY-MM-DD); sunucu da bu günü kullanır. */
export function teamToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** YYYY-MM-DD + n gün. */
export function plusDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
