import { describe, expect, it } from "vitest";
import {
  FIT,
  TABLE_MAX_COLS,
  TABLE_MAX_ROWS,
  ZOOM_MAX,
  clampView,
  cutTable,
  decodeText,
  fitSize,
  looksLikePdf,
  parseCsvTable,
  step,
  swipeDir,
  viewerKind,
  zoomAt,
} from "./viewerKind";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("viewerKind", () => {
  it("büyük harfli uzantıyı tanır, uzantısız dosyayı açmaz", () => {
    expect(viewerKind("EKRAN.PNG")).toBe("image");
    expect(viewerKind("dosya")).toBe("none");
  });
});

describe("decodeText", () => {
  it("UTF-8 ve Windows-1254 Türkçeyi doğru okur", () => {
    expect(decodeText(bytes("İğdır şğüöç"))).toBe("İğdır şğüöç");
    // "İğdır", Windows-1254 baytlarıyla.
    expect(decodeText(new Uint8Array([0xdd, 0xf0, 0x64, 0xfd, 0x72]))).toBe("İğdır");
  });

  it("UTF-16 işaretini tanır", () => {
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0x00]))).toBe("A");
  });
});

describe("looksLikePdf", () => {
  it("imza başta ya da ilk 1024 baytta olmalı", () => {
    expect(looksLikePdf(bytes("%PDF-1.7 ..."))).toBe(true);
    expect(looksLikePdf(bytes("\n\n%PDF-1.4"))).toBe(true);
    expect(looksLikePdf(bytes("<html>"))).toBe(false);
    expect(looksLikePdf(new Uint8Array())).toBe(false);
  });
});

describe("parseCsvTable", () => {
  it("virgül, noktalı virgül ve sekme ayırıcısını tanır", () => {
    for (const sep of [",", ";", "\t"]) {
      expect(parseCsvTable(`a${sep}b\r\n1${sep}2`).map((r) => r.cells)).toEqual([
        ["a", "b"],
        ["1", "2"],
      ]);
    }
  });

  it("tırnak içinde ayırıcı, tırnak ve satır sonu olabilir; BOM ve boş satır atlanır", () => {
    expect(parseCsvTable('\uFEFFad;not\n"A;B";"x ""y""\nz"\n\n;\nson;1')).toEqual([
      { n: 1, cells: ["ad", "not"] },
      { n: 2, cells: ["A;B", 'x "y"\nz'] },
      { n: 5, cells: ["son", "1"] },
    ]);
  });

  it("boş dosya boş tablo verir", () => {
    expect(parseCsvTable("")).toEqual([]);
  });
});

describe("cutTable", () => {
  it("satır ve sütunu sınırlar, kısa satırı tamamlar", () => {
    const wide = { n: 1, cells: Array.from({ length: TABLE_MAX_COLS + 5 }, (_, i) => String(i)) };
    const cut = cutTable([wide, ...Array.from({ length: TABLE_MAX_ROWS }, (_, i) => ({ n: i + 2, cells: ["x"] }))]);
    expect(cut.rows).toHaveLength(TABLE_MAX_ROWS);
    expect(cut.rows[1]!.cells).toHaveLength(TABLE_MAX_COLS);
    expect(cut.truncated).toBe(true);
    expect(cutTable([{ n: 1, cells: ["a"] }])).toEqual({ rows: [{ n: 1, cells: ["a"] }], truncated: false });
  });
});

describe("yakınlaştırma", () => {
  it("resmi alana sığdırır, küçük resmi büyütmez, yan çevirince ölçüler yer değiştirir", () => {
    expect(fitSize(2000, 1000, 1000, 1000, 0)).toEqual({ w: 1000, h: 500, ratio: 0.5 });
    expect(fitSize(100, 50, 1000, 1000, 0).ratio).toBe(1);
    expect(fitSize(1000, 2000, 1000, 500, 0).ratio).toBe(0.25);
    expect(fitSize(1000, 2000, 1000, 500, 3).ratio).toBe(0.5);
    expect(fitSize(0, 0, 10, 10, 0).ratio).toBe(0);
  });

  it("imlecin altındaki nokta yerinde kalır; sınırlar aşılmaz", () => {
    expect(zoomAt(FIT, 2, 100, 50)).toEqual({ scale: 2, x: -100, y: -50 });
    expect(zoomAt(FIT, 100).scale).toBe(ZOOM_MAX);
    expect(zoomAt({ scale: 2, x: 0, y: 0 }, 0.1).scale).toBe(1);
  });

  it("kayma taşan kısımla sınırlıdır; sığan resim ortada kalır", () => {
    expect(clampView({ scale: 1, x: 80, y: -9 }, 500, 500, 1000, 1000)).toEqual(FIT);
    expect(clampView({ scale: 2, x: 900, y: 0 }, 1000, 500, 1000, 1000)).toEqual({ scale: 2, x: 500, y: 0 });
  });
});

describe("geçiş", () => {
  it("uçlarda durur", () => {
    expect([step(0, -1, 3), step(0, 1, 3), step(2, 1, 3)]).toEqual([0, 1, 2]);
  });

  it("sola kaydırma sonrakine geçer; Arapçada ters; kısa ya da dikey hareket sayılmaz", () => {
    expect(swipeDir(-80, 5, false)).toBe(1);
    expect(swipeDir(80, 5, false)).toBe(-1);
    expect(swipeDir(-80, 5, true)).toBe(-1);
    expect(swipeDir(30, 0, false)).toBe(0);
    expect(swipeDir(80, 90, false)).toBe(0);
  });
});
