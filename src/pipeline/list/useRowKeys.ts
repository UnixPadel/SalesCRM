import { useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent, type RefObject } from "react";
import { nextStop } from "./rowKeys";

/** Kısa ömürlü kayıt çubuğu ve açık seçim kutusu durak sayılmaz: kendi tuşları ve sekme sırası vardır. */
const OWN_KEYS = ".qbar, .ll-pick";

const stopsIn = (root: Element): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>("button, a[href], input, [tabindex]")].filter(
    (el) => !el.closest(OWN_KEYS) && !(el as HTMLButtonElement).disabled,
  );

/**
 * Klavyeyle gelinen hücreyi yapışık sütunların ve başlığın altından çıkarır (payları tracking.css'te). Tarayıcı odakta
 * bu payı hesaba katmaz. Fareyle tıklamada çalışmaz: hücre basma ile bırakma arasında yer değiştirmesin.
 */
export function revealFocus(e: FocusEvent<HTMLTableElement>): void {
  const el = e.target as HTMLElement;
  // Süzgeç penceresinin içi ve kendisi yapışık duran bölüm adı kaydırılmaz.
  if (!e.currentTarget.contains(el) || el.closest("dialog, .g-btn") || !el.matches(":focus-visible")) return;
  const target = el.closest("tbody") ? el.closest("td, th") : el;
  target?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/**
 * Lead tablosunun gövdesi klavyede tek Tab durağıdır; içinde ok tuşlarıyla gezilir (`nextStop`). 100 satırda yaklaşık
 * 1700 düğme vardır, Tab ile tabloyu geçmek mümkün değildi. Son durulan yer hatırlanır. `tabindex` doğrudan DOM'a
 * yazılır: gezinmek React'i çalıştırmaz. `rows` ya da `layout` değişince duraklar yeniden işaretlenir. Tablo gerçek
 * `<table>` kalır, ekran okuyucunun tablo komutları değişmez.
 */
export function useRowKeys(
  rows: unknown,
  layout: unknown,
): {
  ref: RefObject<HTMLTableSectionElement>;
  onFocus: (e: FocusEvent<HTMLTableSectionElement>) => void;
  onKeyDown: (e: KeyboardEvent<HTMLTableSectionElement>) => void;
} {
  const ref = useRef<HTMLTableSectionElement>(null);
  const active = useRef<HTMLElement | null>(null);

  const activate = (el: HTMLElement) => {
    if (active.current !== el && active.current) active.current.tabIndex = -1;
    active.current = el;
    el.tabIndex = 0;
  };

  // Satırlar ya da sütunlar değişince: yeni gelen satırların öğeleri de sıradan çıkar, tek durak kalır.
  useLayoutEffect(() => {
    const body = ref.current;
    if (!body) return;
    const all = stopsIn(body);
    const kept = active.current && all.includes(active.current) ? active.current : all[0];
    for (const el of all) if (el !== kept && el.getAttribute("tabindex") !== "-1") el.tabIndex = -1;
    if (kept) activate(kept);
  }, [rows, layout]);

  /** Olay `body`'ye çizilen bir menüden (ToneMenu) de gelebilir; yalnız tablodaki duraklar sayılır. */
  const stopOf = (body: HTMLElement, target: EventTarget): HTMLElement | null => {
    const el = target as HTMLElement;
    return body.contains(el) && !el.closest(OWN_KEYS) && el.matches("button, a[href], input, [tabindex]") ? el : null;
  };

  return {
    ref,
    onFocus: (e) => {
      const el = stopOf(e.currentTarget, e.target);
      if (el) activate(el);
    },
    onKeyDown: (e) => {
      if (e.defaultPrevented || e.altKey || e.shiftKey || e.metaKey) return;
      const body = e.currentTarget;
      const el = stopOf(body, e.target);
      const td = el?.closest<HTMLTableCellElement>("td, th");
      const tr = td?.closest("tr");
      if (!el || !td || !tr) return;
      const stopsAt = (row: number, cell: number) => {
        const c = body.rows[row]?.cells[cell];
        return c ? stopsIn(c) : [];
      };
      const to = nextStop({ row: tr.sectionRowIndex, cell: td.cellIndex, item: stopsIn(td).indexOf(el) }, e.key, {
        rows: body.rows.length,
        cells: tr.cells.length,
        count: (r, c) => stopsAt(r, c).length,
        ctrl: e.ctrlKey,
        rtl: document.documentElement.dir === "rtl",
      });
      if (!to) return;
      e.preventDefault();
      stopsAt(to.row, to.cell)[to.item]?.focus({ preventScroll: true });
    },
  };
}
