import type { Lang } from "./lang";

/** Kelime başı sayılmayan önceki karakter: harf, rakam, birleşik işaret, kesme işareti, alt çizgi (Chromium kuralı). */
const IN_WORD = /[\p{L}\p{N}\p{M}'’_]/u;

/**
 * Kelime başındaki küçük "i"leri dile göre büyütür: Türkçede "İ", öteki dillerde "I" (DOM'suz; testler buradan okur).
 * `prev`: metinden hemen önce gelen karakter (yoksa kelime başı sayılır). Kullanımı: titleCase.ts.
 */
export function capitalI(text: string, lang: Lang, prev = ""): string {
  if (!text.includes("i")) return text;
  const cap = lang === "tr" ? "İ" : "I";
  let out = "";
  let before = prev;
  for (const ch of text) {
    out += ch === "i" && !IN_WORD.test(before) ? cap : ch;
    before = ch;
  }
  return out;
}
