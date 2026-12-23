import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../components/ui";
import type { ChoiceLook } from "./choiceLook";

export interface ToneOption {
  value: string;
  label: string;
  look: ChoiceLook;
}

const GAP = 4;
const EDGE = 8;

/** Renkli, simgeli tek etiket: menüde seçilenin pencerede görünen hâli. */
export function TonePill({ look, children }: { look: ChoiceLook; children: string }) {
  return (
    <span className={`tone-pill fill-${look.fill}`}>
      <Icon name={look.icon} size={16} /> {children}
    </span>
  );
}

/**
 * Renkli, simgeli seçim menüsü (2026-12-23): lead listesinin aşama ve müşteri durumu hücreleri ile toplu işlem çubuğu
 * kullanır. `body`'ye çizilir; tablo kenarında kesilmez. Altta yer yoksa düğmenin üstünde açılır, sayfa kayınca kapanır.
 * Klavye: ↑↓ Home End gezer, harf o harfle başlayana gider, Esc kapatır.
 */
export function ToneMenu({
  anchor,
  label,
  options,
  value,
  onPick,
  onClose,
}: {
  /** Menüyü açan düğme; menü onun yanına açılır, kapanınca odak ona döner. */
  anchor: RefObject<HTMLButtonElement>;
  label: string;
  options: readonly ToneOption[];
  /** Şu anki değer (işaretli çizilir); toplu işlemde yoktur. */
  value?: string;
  onPick: (value: string) => void;
  onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>("button") ?? [])];

  useLayoutEffect(() => {
    const m = menu.current;
    const a = anchor.current?.getBoundingClientRect();
    if (!m || !a) return;
    const below = window.innerHeight - a.bottom - GAP - EDGE;
    const above = a.top - GAP - EDGE;
    const up = m.offsetHeight > below && above > below;
    m.style.maxHeight = `${up ? above : below}px`;
    m.style.top = `${up ? a.top - GAP - m.offsetHeight : a.bottom + GAP}px`;
    const left = document.documentElement.dir === "rtl" ? a.right - m.offsetWidth : a.left;
    m.style.left = `${Math.max(EDGE, Math.min(left, window.innerWidth - m.offsetWidth - EDGE))}px`;
    const all = items();
    (all.find((el) => el.getAttribute("aria-checked") === "true") ?? all[0])?.focus({ preventScroll: true });
  }, [anchor]);

  useEffect(() => {
    const outside = (e: Event) => {
      const at = e.target as Node;
      if (!menu.current?.contains(at) && !anchor.current?.contains(at)) closeRef.current();
    };
    const at = () => anchor.current?.getBoundingClientRect();
    const opened = at();
    // Menü açılmadan önceki kaymanın olayı geç gelebilir (ok tuşuyla hücreye gelip hemen Enter'a basınca): düğme
    // yerindeyse menü kapanmaz.
    const scrolled = (e: Event) => {
      if (menu.current?.contains(e.target as Node)) return;
      const now = at();
      if (!opened || !now || Math.abs(now.top - opened.top) > 1 || Math.abs(now.left - opened.left) > 1)
        closeRef.current();
    };
    const resized = () => closeRef.current();
    document.addEventListener("pointerdown", outside);
    window.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", resized);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", resized);
    };
  }, [anchor]);

  const onKeyDown = (e: KeyboardEvent) => {
    const all = items();
    const i = all.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => {
      e.preventDefault();
      all[(n + all.length) % all.length]?.focus();
    };
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      anchor.current?.focus();
    } else if (e.key === "Tab") {
      // Odak düğmeye döner, sekme oradan sürer.
      anchor.current?.focus();
      onClose();
    } else if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(all.length - 1);
    else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const starts = (el: HTMLElement) =>
        (el.textContent ?? "").trim().toLocaleLowerCase().startsWith(e.key.toLocaleLowerCase());
      const next = [...all.slice(i + 1), ...all.slice(0, i + 1)].find(starts);
      if (next) go(all.indexOf(next));
    }
  };

  return createPortal(
    <div ref={menu} className="tone-menu" role="menu" aria-label={label} onKeyDown={onKeyDown}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role={value === undefined ? "menuitem" : "menuitemradio"}
          aria-checked={value === undefined ? undefined : o.value === value}
          className={`btn tone-opt fill-${o.look.fill}`}
          onClick={() => {
            onClose();
            anchor.current?.focus();
            onPick(o.value);
          }}
        >
          <Icon name={o.look.icon} />
          <span>{o.label}</span>
          {o.value === value && <Icon name="check" size={16} />}
        </button>
      ))}
    </div>,
    document.body,
  );
}
