import { describe, expect, it } from "vitest";
import { isAnimatedWebp, shrinkImage, shrunkName, targetSize, worthIt } from "./imageShrink";

describe("targetSize", () => {
  it("kısa kenarı 1600 piksele indirir, oranı korur", () => {
    expect(targetSize(4000, 3000)).toEqual({ w: 2133, h: 1600 });
    expect(targetSize(3000, 4000)).toEqual({ w: 1600, h: 2133 });
  });

  it("uzun ekran görüntüsünü ve küçük resmi küçültmez", () => {
    expect(targetSize(1080, 8000)).toEqual({ w: 1080, h: 8000 });
    expect(targetSize(300, 200)).toEqual({ w: 300, h: 200 });
  });
});

describe("shrunkName", () => {
  it("ad kalır, uzantı yeni türe göre değişir", () => {
    expect(shrunkName("ekran.goruntusu.PNG", "image/webp")).toBe("ekran.goruntusu.webp");
    expect(shrunkName("foto.heic", "image/jpeg")).toBe("foto.jpg");
  });
});

describe("worthIt", () => {
  it("en az %10 küçükse kullanılır; HEIC'in çevrilmişi her zaman", () => {
    expect(worthIt("a.png", 1000, 900)).toBe(true);
    expect(worthIt("a.png", 1000, 901)).toBe(false);
    expect(worthIt("a.png", 1000, 0)).toBe(false);
    expect(worthIt("a.heic", 1000, 2000)).toBe(true);
  });
});

describe("isAnimatedWebp", () => {
  const head = (chunk: string, flags: number) => {
    const b = new Uint8Array(21);
    b.set(new TextEncoder().encode("RIFF\0\0\0\0WEBP" + chunk));
    b[20] = flags;
    return b;
  };
  it("yalnız hareket biti olan VP8X", () => {
    expect(isAnimatedWebp(head("VP8X", 0x02))).toBe(true);
    expect(isAnimatedWebp(head("VP8X", 0x10))).toBe(false);
    expect(isAnimatedWebp(head("VP8 ", 0x02))).toBe(false);
    expect(isAnimatedWebp(new Uint8Array(4))).toBe(false);
  });
});

describe("shrinkImage", () => {
  it("görsel olmayan ve açılamayan dosya olduğu gibi döner", async () => {
    const pdf = new File(["x"], "a.pdf");
    expect(await shrinkImage(pdf)).toEqual({ file: pdf, thumb: null });
    // Node'da createImageBitmap yok: tarayıcının açamadığı görselle aynı yol.
    const png = new File(["x"], "a.png");
    expect((await shrinkImage(png)).file).toBe(png);
  });
});
