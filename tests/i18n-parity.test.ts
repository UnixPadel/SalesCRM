// Dillerin sözlük uyumu: ayrı dosyadaki dillerde (Arapça, Rusça) eksik ya da fazla anahtar olmamalı, her anahtarın
// yer tutucuları ({n}, {name}…) bütün dillerde aynı olmalı ve ICU çoğul blokları her sayı için çözülmeli. Çevirmen
// yer tutucuyu silerse ya da adını çevirirse bu test kırılır.
import { beforeAll, describe, expect, it } from "vitest";
import { DICT, loadLang, translate } from "../src/i18n/dict";
import { LANGS, type Lang } from "../src/i18n/lang";
import { AR, AR_REF } from "../src/i18n/ar";
import { RU, RU_REF } from "../src/i18n/ru";

const entries = Object.entries(DICT) as [string, readonly [string, string]][];
/** Ayrı dosyadaki diller ve aşama/kayıp nedeni adları. Yeni dil buraya da eklenir. */
const SEPARATE: Partial<Record<Lang, { dict: Record<string, string>; ref: Readonly<Record<string, string>> }>> = {
  ar: { dict: AR, ref: AR_REF },
  ru: { dict: RU, ref: RU_REF },
};
const text = (key: string, lang: Lang): string =>
  lang === "tr" || lang === "en" ? DICT[key as keyof typeof DICT][lang === "tr" ? 0 : 1] : SEPARATE[lang]!.dict[key]!;

/** Metindeki değişken adları: çoğul bloğunun değişkeni (`{n, plural, …}`) ve blok dışındaki düz `{ad}`'lar. */
function placeholders(s: string): string[] {
  const names = new Set<string>();
  for (const m of s.matchAll(/\{(\w+), plural,/g)) names.add(m[1]!);
  // Çoğul bloklarının gövdesi (`one {has} other {have}`) değişken değildir; önce bloklar çıkarılır.
  const flat = s.replace(/\{\w+, plural,(?:\s*(?:=\d+|\w+) \{(?:[^{}]|\{\w+\})*\})+\s*\}/g, "");
  for (const m of flat.matchAll(/\{(\w+)\}/g)) names.add(m[1]!);
  return [...names].sort();
}

beforeAll(() => Promise.all(LANGS.map((l) => loadLang(l.code))));

describe("sözlük uyumu (TR / EN / AR / RU)", () => {
  it("her dilin ayrı dosyası var", () => {
    expect(LANGS.map((l) => l.code).filter((l) => l !== "tr" && l !== "en" && !SEPARATE[l])).toEqual([]);
  });

  it.each(Object.keys(SEPARATE))("%s sözlüğünde eksik ya da fazla anahtar yok", (lang) => {
    expect(Object.keys(SEPARATE[lang as Lang]!.dict).sort()).toEqual(entries.map(([k]) => k).sort());
  });

  it("hiçbir metin boş değil", () => {
    const empty = entries.flatMap(([k]) => LANGS.filter((l) => !text(k, l.code).trim()).map((l) => `${k} (${l.code})`));
    expect(empty).toEqual([]);
  });

  it("yer tutucular bütün dillerde aynı", () => {
    const diff = entries
      .filter(([k]) => new Set(LANGS.map((l) => placeholders(text(k, l.code)).join(","))).size > 1)
      .map(([k]) => `${k}: ${LANGS.map((l) => `${l.code}=[${placeholders(text(k, l.code))}]`).join(" ")}`);
    expect(diff).toEqual([]);
  });

  it("çoğul blokları her sayı için çözülür", () => {
    const bad: string[] = [];
    for (const [k] of entries) {
      for (const { code } of LANGS) {
        if (!text(k, code).includes(", plural,")) continue;
        for (const n of [0, 1, 2, 3, 5, 11, 21, 22, 100, 101]) {
          const out = translate(code, k, { n });
          if (out.includes("plural") || out.includes("#") || /\{n\b/.test(out))
            bad.push(`${k} (${code}, n=${n}): ${out}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("sayı uyumu", () => {
    expect(translate("en", "list.count", { n: 1 })).toBe("1 lead");
    expect(translate("en", "list.count", { n: 12 })).toBe("12 leads");
    expect(translate("tr", "list.count", { n: 12 })).toBe("12 lead");
    expect(translate("en", "today.hot", { n: 1 })).toContain("1 open lead planning installation within 3 months has");
    expect(translate("ar", "list.count", { n: 2 })).toBe("عميلان محتملان");
    expect(translate("ar", "list.count", { n: 5 })).toBe("5 عملاء محتملين");
    expect(translate("ar", "list.count", { n: 25 })).toBe("25 عميلًا محتملًا");
    expect(translate("ar", "list.count", { n: 100 })).toBe("100 عميل محتمل");
    expect(translate("ru", "list.count", { n: 1 })).toBe("1 лид");
    expect(translate("ru", "list.count", { n: 2 })).toBe("2 лида");
    expect(translate("ru", "list.count", { n: 5 })).toBe("5 лидов");
    expect(translate("ru", "list.count", { n: 11 })).toBe("11 лидов");
    expect(translate("ru", "list.count", { n: 21 })).toBe("21 лид");
    expect(translate("ru", "list.count", { n: 24 })).toBe("24 лида");
  });

  it.each(Object.keys(SEPARATE))("aşama ve kayıp nedeni adlarının %s karşılığı var", (lang) => {
    const ref = SEPARATE[lang as Lang]!.ref;
    for (const code of ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL", "WON", "LOST"]) {
      expect(ref[`stage.${code}`], code).toBeTruthy();
    }
    expect(Object.keys(ref).sort()).toEqual(Object.keys(AR_REF).sort());
  });
});
