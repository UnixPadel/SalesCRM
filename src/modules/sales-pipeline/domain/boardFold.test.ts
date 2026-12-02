import { describe, expect, it } from "vitest";
import { BOARD_FOLD, foldBoard } from "./boardFold";
import type { StageCode } from "./stage";

const NOW = new Date("2026-12-01T10:00:00Z");
const item = (id: string, currentStage: StageCode, days: number) => ({
  id,
  currentStage,
  stageEnteredAt: new Date(NOW.getTime() - days * 86_400_000),
});

describe("boardFold", () => {
  it("eski Kazanıldı / Kaybedildi gönderilmez, sayısı gider; son 30 gün kalır", () => {
    expect(BOARD_FOLD).toEqual({ closedDays: 30 });
    const r = foldBoard(
      [item("won-new", "WON", 29), item("won-old", "WON", 31), item("l1", "LOST", 200), item("l2", "LOST", 45)],
      NOW,
    );
    expect(r.visible.map((i) => i.id)).toEqual(["won-new"]);
    expect(r.hiddenClosed).toEqual({ WON: 1, LOST: 2 });
  });

  it("açık lead ne kadar eski olursa olsun görünür", () => {
    const items = (["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL"] as const).map((s) => item(s, s, 400));
    expect(foldBoard(items, NOW)).toEqual({ visible: items, hiddenClosed: {} });
  });

  it("sınır kurala göre değişir", () => {
    expect(foldBoard([item("a", "WON", 10)], NOW, { closedDays: 5 }).hiddenClosed).toEqual({ WON: 1 });
  });
});
