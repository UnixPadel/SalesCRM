import { isTerminal, type StageCode } from "./stage";

/**
 * Pano eskileri katlar (2026-12-01, ADR-0017): Kazanıldı / Kaybedildi'de yalnız son `closedDays` günde kapananlar
 * gönderilir, daha eskilerin yalnız sayısı gider. Açık sütunlardaki lead'lerin hepsi görünür ("Uyuyan" grubu
 * 2026-12-02'de kalktı). Veride hiçbir şey değişmez; lead listesi, raporlar ve Excel hepsini görür.
 */
export const BOARD_FOLD = { closedDays: 30 } as const;

export interface FoldableItem {
  currentStage: StageCode;
  /** Bulunduğu aşamaya giriş anı (kapanmış lead'de kapanış anı). */
  stageEnteredAt: Date;
}

const DAY_MS = 86_400_000;

export interface BoardFoldResult<T> {
  /** Gönderilen lead'ler: eski kapanmışlar hariç hepsi. */
  visible: T[];
  /** Aşama başına gönderilmeyen eski kapanmış lead sayısı (yalnız WON / LOST). */
  hiddenClosed: Partial<Record<StageCode, number>>;
}

export function foldBoard<T extends FoldableItem>(
  items: readonly T[],
  now: Date,
  rules: { closedDays: number } = BOARD_FOLD,
): BoardFoldResult<T> {
  const closedBefore = now.getTime() - rules.closedDays * DAY_MS;
  const visible: T[] = [];
  const hiddenClosed: Partial<Record<StageCode, number>> = {};
  for (const i of items) {
    if (isTerminal(i.currentStage) && i.stageEnteredAt.getTime() < closedBefore) {
      hiddenClosed[i.currentStage] = (hiddenClosed[i.currentStage] ?? 0) + 1;
    } else visible.push(i);
  }
  return { visible, hiddenClosed };
}
