import { isTerminal, type StageCode } from "./stage";

/**
 * Pano eskileri katlar (2026-12-01, ADR-0017): eski lead'ler sütunlarda yer kaplamaz. Veride hiçbir şey değişmez;
 * lead listesi, raporlar ve Excel hepsini görmeye devam eder. Kural tek sabittir; arayüz sayıları buradan alır.
 *
 * - Kazanıldı / Kaybedildi: yalnız son `closedDays` günde kapananlar gönderilir; daha eskilerin yalnız sayısı gider.
 * - Açık sütunlar: son `dormantDays` gündür dokunulmayan lead "uyuyan"dır; gönderilir ama sütunun altında katlı durur.
 *   Dokunma = aşama değişikliği, temas ya da planlı iş (vadesi geçmiş olsa da); hangisi en yeniyse.
 */
export const BOARD_FOLD = { closedDays: 30, dormantDays: 60 } as const;

export interface BoardFoldRules {
  closedDays: number;
  dormantDays: number;
}

export interface FoldableItem {
  id: string;
  currentStage: StageCode;
  /** Bulunduğu aşamaya giriş anı (kapanmış lead'de kapanış anı). */
  stageEnteredAt: Date;
  contact: { lastAt: Date | null };
  nextActivity: { dueAt: Date } | null;
}

const DAY_MS = 86_400_000;

/** Lead'e en son ne zaman dokunuldu: aşamaya giriş, son temas ve en yakın planlı işin en yenisi. */
export function lastTouchAt(i: Omit<FoldableItem, "id" | "currentStage">): Date {
  let at = i.stageEnteredAt.getTime();
  if (i.contact.lastAt) at = Math.max(at, i.contact.lastAt.getTime());
  if (i.nextActivity) at = Math.max(at, i.nextActivity.dueAt.getTime());
  return new Date(at);
}

export interface BoardFoldResult<T> {
  /** Gönderilen lead'ler: eski kapanmışlar hariç hepsi (uyuyanlar dahil). */
  visible: T[];
  /** Aşama başına gönderilmeyen eski kapanmış lead sayısı (yalnız WON / LOST). */
  hiddenClosed: Partial<Record<StageCode, number>>;
  /** Açık sütunlarda katlı gösterilecek uyuyan lead kimlikleri. */
  dormantIds: string[];
}

export function foldBoard<T extends FoldableItem>(
  items: readonly T[],
  now: Date,
  rules: BoardFoldRules = BOARD_FOLD,
): BoardFoldResult<T> {
  const closedBefore = now.getTime() - rules.closedDays * DAY_MS;
  const dormantBefore = now.getTime() - rules.dormantDays * DAY_MS;
  const visible: T[] = [];
  const hiddenClosed: Partial<Record<StageCode, number>> = {};
  const dormantIds: string[] = [];
  for (const i of items) {
    if (isTerminal(i.currentStage)) {
      if (i.stageEnteredAt.getTime() < closedBefore) {
        hiddenClosed[i.currentStage] = (hiddenClosed[i.currentStage] ?? 0) + 1;
        continue;
      }
    } else if (lastTouchAt(i).getTime() < dormantBefore) {
      dormantIds.push(i.id);
    }
    visible.push(i);
  }
  return { visible, hiddenClosed, dormantIds };
}
