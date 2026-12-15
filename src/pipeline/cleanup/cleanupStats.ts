/**
 * Lead temizliği ilerleme ekranının sayımları (2026-12-15). Saf: lead listesi satırlarından (grup sunucudan gelir)
 * sorumlu bazında sayar; "bugün işlenen" ve günlük hedef burada. React yok (test edilir).
 */
import type { CleanupSegmentDto, LeadListDto } from "../../modules/sales-pipeline/api/dto";
import { SEGMENT_ORDER } from "./cleanupView";

/** Temizliğin hedef süresi (iş günü): adım 1 ve 2A için yönetici başına günlük norm buradan. */
export const CLEANUP_WORKDAYS = 10;
/** Günlük normu belirleyen gruplar: Yeni, Sonraki adımı yok, Ulaşılamayan. */
export const WORKLOAD_SEGMENTS: readonly CleanupSegmentDto[] = ["new", "no_next_step", "unreached"];

export type SegmentCounts = Record<CleanupSegmentDto, number>;

export interface OwnerCleanupRow {
  /** null = ortak havuz. */
  ownerId: string | null;
  counts: SegmentCounts;
  /** Açık lead sayısı (grubu olanlar). */
  open: number;
  /** Bugün temas kaydedilen ya da bugün kapatılan lead. */
  today: number;
  /** Günlük norm: iş yükü grupları / CLEANUP_WORKDAYS, yukarı yuvarlı. */
  dailyTarget: number;
}

export interface CleanupStats {
  totals: SegmentCounts;
  open: number;
  /** Açık işi olmayan bütün açık lead'ler (grubu ne olursa olsun): hedef 0. */
  withoutNextStep: number;
  /** Dönüş yok ve en az iki kanal denendi: kapatılmayı bekliyor. */
  closeSuggested: number;
  today: number;
  byOwner: OwnerCleanupRow[];
}

const emptyCounts = (): SegmentCounts => Object.fromEntries(SEGMENT_ORDER.map((s) => [s, 0])) as SegmentCounts;

/** `day` ISO anı takvim gününe (YYYY-MM-DD, ekibin saat dilimi) çevirir; `today` aynı biçimde. */
export function cleanupStats(rows: readonly LeadListDto[], day: (iso: string) => string, today: string): CleanupStats {
  const totals = emptyCounts();
  const owners = new Map<string | null, OwnerCleanupRow>();
  const rowOf = (ownerId: string | null) => {
    let r = owners.get(ownerId);
    if (!r) owners.set(ownerId, (r = { ownerId, counts: emptyCounts(), open: 0, today: 0, dailyTarget: 0 }));
    return r;
  };
  let open = 0;
  let withoutNextStep = 0;
  let closeSuggested = 0;
  let todayTotal = 0;

  for (const l of rows) {
    const closed = l.currentStage === "WON" || l.currentStage === "LOST";
    const touchedToday =
      (l.contact.lastAt !== null && day(l.contact.lastAt) === today) || (closed && day(l.stageEnteredAt) === today);
    if (touchedToday) {
      rowOf(l.assignedUserId).today++;
      todayTotal++;
    }
    if (!l.cleanup) continue;
    const r = rowOf(l.assignedUserId);
    r.counts[l.cleanup.segment]++;
    r.open++;
    totals[l.cleanup.segment]++;
    open++;
    // Listedeki "Takipsiz" süzgeciyle aynı: açık iş de zincir hatırlatması da yok (`rotting`).
    if (l.rotting) withoutNextStep++;
    if (l.cleanup.closeSuggested) closeSuggested++;
  }

  for (const r of owners.values()) {
    const load = WORKLOAD_SEGMENTS.reduce((s, k) => s + r.counts[k], 0);
    r.dailyTarget = Math.ceil(load / CLEANUP_WORKDAYS);
  }

  return {
    totals,
    open,
    withoutNextStep,
    closeSuggested,
    today: todayTotal,
    byOwner: [...owners.values()],
  };
}
