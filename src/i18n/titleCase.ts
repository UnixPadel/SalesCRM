/**
 * Başlık büyütmesinde kelime başı "i": CSS `text-transform: capitalize` belge dilini izlemiyor. Tarayıcıya göre Türkçede
 * "Olarak Işaretle" (Chrome 156), bilgisayarı Türkçe olanlarda İngilizcede "Sign İn" (Chrome 159, 2026-12-28) çıkıyor.
 * `uppercase` dili izliyor, `capitalize` izlemiyor.
 *
 * Çözüm: büyütülerek çizilen (hesaplanmış stili `capitalize` olan) öğelerdeki metinde kelime başı "i" harfleri arayüz
 * diline göre önceden "İ" (Türkçe) ya da "I" (öteki diller) yapılır; CSS büyük harfe dokunmaz. Hangi öğelerin
 * büyütüldüğünü CSS belirler (styles.css, `.no-cap` istisnaları dahil); burada seçici listesi tekrarlanmaz.
 */
import type { Lang } from "./lang";
import { capitalI } from "./capitalI";

const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "SELECT", "OPTION"]);

/** Düzeltilen düğümün ilk metni: dil değişince iki dilde aynı olan metni React yeniden yazmaz, harf buradan yenilenir. */
const originals = new WeakMap<Text, { from: string; to: string }>();

function fixNode(node: Text, lang: Lang) {
  const el = node.parentElement;
  if (!el || SKIP.has(el.tagName) || el.isContentEditable) return;
  const known = originals.get(node);
  const text = known && known.to === node.data ? known.from : node.data;
  if (!text.includes("i")) return;
  if (getComputedStyle(el).textTransform !== "capitalize") return;
  const prevText = node.previousSibling?.textContent ?? "";
  const next = capitalI(text, lang, prevText.slice(-1));
  if (next === text) return;
  originals.set(node, { from: text, to: next });
  if (next !== node.data) node.data = next;
}

function fixTree(root: Node, lang: Lang) {
  if (root.nodeType === Node.TEXT_NODE) return fixNode(root as Text, lang);
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) fixNode(n as Text, lang);
}

/** Belgeyi izler; yeni çizilen ya da değişen metinleri düzeltir. Döndürdüğü işlev izlemeyi durdurur. */
export function watchTitleCase(lang: Lang, root: HTMLElement = document.body): () => void {
  fixTree(root, lang);
  const obs = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "characterData") fixNode(r.target as Text, lang);
      else r.addedNodes.forEach((n) => fixTree(n, lang));
    }
  });
  obs.observe(root, { subtree: true, childList: true, characterData: true });
  return () => obs.disconnect();
}
