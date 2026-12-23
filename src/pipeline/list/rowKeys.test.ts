import { describe, expect, it } from "vitest";
import { nextStop, type Stop } from "./rowKeys";

// Sütunlar: kutucuk+ad (2), telefon (3 ya da boş), düz metin (0), durum (1).
const GRID = [
  [2, 3, 0, 1],
  [2, 0, 0, 1],
  [2, 2, 0, 1],
];
const go = (at: [number, number, number], key: string, over: { ctrl?: boolean; rtl?: boolean } = {}) => {
  const [row, cell, item] = at;
  const to: Stop | null = nextStop({ row, cell, item }, key, {
    rows: GRID.length,
    cells: GRID[0]!.length,
    count: (r, c) => GRID[r]![c]!,
    ...over,
  });
  return to && [to.row, to.cell, to.item];
};

describe("tabloda ok tuşları", () => {
  it("↓ ve ↑ aynı sütunda kalır, o sütunu boş olan satırı atlar", () => {
    expect(go([0, 0, 1], "ArrowDown")).toEqual([1, 0, 1]);
    expect(go([0, 1, 0], "ArrowDown")).toEqual([2, 1, 0]);
    expect(go([2, 1, 0], "ArrowUp")).toEqual([0, 1, 0]);
  });
  it("hedef hücrede daha az öğe varsa sonuncusunda durur", () => {
    expect(go([0, 1, 2], "ArrowDown")).toEqual([2, 1, 1]);
  });
  it("→ ve ← önce hücrenin içinde, sonra dolu olan komşu hücrede gezer", () => {
    expect(go([0, 0, 0], "ArrowRight")).toEqual([0, 0, 1]);
    expect(go([0, 1, 2], "ArrowRight")).toEqual([0, 3, 0]);
    expect(go([0, 3, 0], "ArrowLeft")).toEqual([0, 1, 2]);
    expect(go([1, 3, 0], "ArrowLeft")).toEqual([1, 0, 1]);
  });
  it("kenarda durur, başka satıra atlamaz", () => {
    expect(go([0, 0, 0], "ArrowUp")).toBeNull();
    expect(go([2, 3, 0], "ArrowDown")).toBeNull();
    expect(go([0, 3, 0], "ArrowRight")).toBeNull();
    expect(go([1, 0, 0], "ArrowLeft")).toBeNull();
  });
  it("Home ve End satırın, Ctrl ile tablonun başına ve sonuna gider", () => {
    expect(go([1, 0, 1], "End")).toEqual([1, 3, 0]);
    expect(go([1, 3, 0], "Home")).toEqual([1, 0, 0]);
    expect(go([1, 0, 1], "End", { ctrl: true })).toEqual([2, 3, 0]);
    expect(go([1, 3, 0], "Home", { ctrl: true })).toEqual([0, 0, 0]);
  });
  it("sağdan sola yazılan dilde ← ileri, → geridir", () => {
    expect(go([0, 0, 0], "ArrowLeft", { rtl: true })).toEqual([0, 0, 1]);
    expect(go([0, 0, 1], "ArrowRight", { rtl: true })).toEqual([0, 0, 0]);
  });
  it("Ctrl ile oklara ve başka tuşlara karışmaz", () => {
    expect(go([0, 0, 0], "ArrowDown", { ctrl: true })).toBeNull();
    expect(go([0, 0, 0], "Enter")).toBeNull();
    expect(go([0, 0, 0], "a")).toBeNull();
  });
});
