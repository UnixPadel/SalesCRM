import { describe, expect, it } from "vitest";
import { BOARD_FOLD, foldBoard, lastTouchAt, type FoldableItem } from "./boardFold";

const NOW = new Date("2026-12-01T10:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

const item = (id: string, over: Partial<FoldableItem> = {}): FoldableItem => ({
  id,
  currentStage: "NEW",
  stageEnteredAt: daysAgo(1),
  contact: { lastAt: null },
  nextActivity: null,
  ...over,
});

describe("boardFold", () => {
  it("kural sabiti: kapanmışta 30 gün, açıkta 60 gün", () => {
    expect(BOARD_FOLD).toEqual({ closedDays: 30, dormantDays: 60 });
  });

  it("son dokunma: aşamaya giriş, son temas ve planlı işin en yenisi", () => {
    expect(lastTouchAt({ stageEnteredAt: daysAgo(90), contact: { lastAt: daysAgo(10) }, nextActivity: null })).toEqual(
      daysAgo(10),
    );
    expect(
      lastTouchAt({ stageEnteredAt: daysAgo(90), contact: { lastAt: null }, nextActivity: { dueAt: daysAgo(-3) } }),
    ).toEqual(daysAgo(-3));
  });

  it("eski Kazanıldı / Kaybedildi gönderilmez, sayısı gider; son 30 gün kalır", () => {
    const r = foldBoard(
      [
        item("won-new", { currentStage: "WON", stageEnteredAt: daysAgo(29) }),
        item("won-old", { currentStage: "WON", stageEnteredAt: daysAgo(31) }),
        item("lost-old-1", { currentStage: "LOST", stageEnteredAt: daysAgo(200) }),
        item("lost-old-2", { currentStage: "LOST", stageEnteredAt: daysAgo(45) }),
      ],
      NOW,
    );
    expect(r.visible.map((i) => i.id)).toEqual(["won-new"]);
    expect(r.hiddenClosed).toEqual({ WON: 1, LOST: 2 });
    expect(r.dormantIds).toEqual([]);
  });

  it("açık sütunda 60 gündür dokunulmayan uyuyan: gönderilir ama katlı; temas ya da planlı iş uyandırır", () => {
    const r = foldBoard(
      [
        item("fresh"),
        item("dormant", { currentStage: "CONTACTED", stageEnteredAt: daysAgo(61) }),
        item("touched", { currentStage: "CONTACTED", stageEnteredAt: daysAgo(120), contact: { lastAt: daysAgo(5) } }),
        item("planned", {
          currentStage: "QUALIFIED",
          stageEnteredAt: daysAgo(120),
          nextActivity: { dueAt: daysAgo(-1) },
        }),
        item("overdue-old", {
          currentStage: "PROPOSAL",
          stageEnteredAt: daysAgo(120),
          nextActivity: { dueAt: daysAgo(70) },
        }),
      ],
      NOW,
    );
    expect(r.visible.map((i) => i.id)).toEqual(["fresh", "dormant", "touched", "planned", "overdue-old"]);
    expect(r.dormantIds).toEqual(["dormant", "overdue-old"]);
    expect(r.hiddenClosed).toEqual({});
  });

  it("sınırlar kurala göre değişir", () => {
    const r = foldBoard([item("a", { stageEnteredAt: daysAgo(10) })], NOW, { closedDays: 5, dormantDays: 7 });
    expect(r.dormantIds).toEqual(["a"]);
  });
});
