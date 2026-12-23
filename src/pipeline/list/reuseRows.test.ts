import { describe, expect, it } from "vitest";
import { reuseRows, sameJson } from "./reuseRows";

const row = (id: string, n = 1) => ({ id, contact: { count: n, last: null as string | null }, tags: ["a", "b"] });

describe("reuseRows", () => {
  it("ilk yüklemede yeni listeyi verir", () => {
    const next = [row("1")];
    expect(reuseRows(null, next)).toBe(next);
  });

  it("hiçbir şey değişmediyse eski diziyi döndürür", () => {
    const prev = [row("1"), row("2")];
    expect(reuseRows(prev, [row("1"), row("2")])).toBe(prev);
  });

  it("yalnız değişen satırın nesnesi yenilenir", () => {
    const prev = [row("1"), row("2")];
    const next = [row("1"), row("2", 5)];
    const out = reuseRows(prev, next);
    expect(out[0]).toBe(prev[0]);
    expect(out[1]).toBe(next[1]);
  });

  it("sıra değişince, satır eklenince ve silinince yeni sıraya uyar", () => {
    const prev = [row("1"), row("2")];
    expect(reuseRows(prev, [row("2"), row("1")])).toEqual([prev[1], prev[0]]);
    expect(reuseRows(prev, [row("3"), row("1"), row("2")]).map((r) => r.id)).toEqual(["3", "1", "2"]);
    expect(reuseRows(prev, [row("2")])).toEqual([prev[1]]);
  });
});

describe("sameJson", () => {
  it("anahtar sırasına bakmaz; eksik anahtar, boş değer ve dizi farkını görür", () => {
    expect(sameJson({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
    expect(sameJson({ a: undefined }, { b: undefined })).toBe(false);
    expect(sameJson({ a: null }, { a: {} })).toBe(false);
    expect(sameJson([], {})).toBe(false);
    expect(sameJson(["a", "b"], ["b", "a"])).toBe(false);
  });
});
