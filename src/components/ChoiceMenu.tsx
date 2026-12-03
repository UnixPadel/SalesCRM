import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./ui";

export interface Choice<V extends string> {
  value: V;
  label: string;
  /** Etiket arayüz dilinden farklı bir dildeyse. */
  lang?: string;
}

/**
 * Tek seçimli açılır liste (dil, görünüm para birimi). Yerleşim:
 *  - "bar": başlıkta, zilin yanında; liste düğmenin altında, yalnız tıklamayla açılır (zil ve hesap menüsü gibi).
 *  - "menu": hesap menüsünde satır; liste yanda (satır başı tarafında), fareyle üstüne gelince de açılır.
 *  - "standalone": giriş sayfasının köşesinde tek başına.
 * Klavye: Enter/Boşluk/ok açar, ↑↓ gezer, harf o harfle başlayana gider, Esc yalnız listeyi kapatır.
 */
export function ChoiceMenu<V extends string>({
  variant,
  icon,
  label,
  ariaLabel,
  title,
  listLabel,
  options,
  value,
  onChange,
}: {
  variant: "bar" | "menu" | "standalone";
  icon: string;
  /** Düğmede görünen yazı. */
  label: string;
  /** Görünen yazı kısaltmaysa okunan tam ad. */
  ariaLabel?: string;
  title?: string;
  listLabel: string;
  options: readonly Choice<V>[];
  value: V;
  onChange: (v: V) => void;
}) {
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hover || pinned;
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const focusOnOpen = useRef(false);
  const leaveTimer = useRef<number | undefined>(undefined);
  const listId = useId();

  const items = () => [...(wrap.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
  const close = () => {
    setHover(false);
    setPinned(false);
  };

  useEffect(() => {
    if (!open) return;
    // Uzun listede seçili satır görünür gelir; yalnız liste kayar.
    const checked = items().find((el) => el.getAttribute("aria-checked") === "true");
    const list = wrap.current?.querySelector<HTMLElement>('[role="menu"]');
    if (checked && list) list.scrollTop = checked.offsetTop - (list.clientHeight - checked.offsetHeight) / 2;
    if (focusOnOpen.current) {
      focusOnOpen.current = false;
      (checked ?? items()[0])?.focus();
    }
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  const choose = (v: V) => {
    onChange(v);
    close();
    btn.current?.focus();
  };

  return (
    <div
      ref={wrap}
      className={"pickmenu pickmenu-" + variant + (open ? " open" : "")}
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse" || variant === "bar") return;
        window.clearTimeout(leaveTimer.current);
        setHover(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        leaveTimer.current = window.setTimeout(() => setHover(false), 160);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        // Yalnız bu liste kapanır; kullanıcı menüsü açık kalır.
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        close();
        btn.current?.focus();
      }}
    >
      <button
        ref={btn}
        type="button"
        className="menu-item pickmenu-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        title={title}
        onClick={(e) => {
          // Klavyeyle (Enter/Boşluk) açılınca odak listeye geçer; fare tıklamasında düğmede kalır.
          if (e.detail === 0 && !pinned) focusOnOpen.current = true;
          setPinned((p) => !p);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            if (open) items()[0]?.focus();
            else {
              focusOnOpen.current = true;
              setPinned(true);
            }
          }
        }}
      >
        <Icon name={icon} size={variant === "bar" ? 18 : 16} />
        <span className="pickmenu-label">{label}</span>
        <Icon name="chevron" size={14} />
      </button>
      {open && (
        <div className="pickmenu-pop">
          <ul className="pickmenu-list" id={listId} role="menu" aria-label={listLabel}>
            {options.map((o, i) => (
              <li key={o.value} role="none">
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={o.value === value}
                  className="menu-item"
                  lang={o.lang}
                  onClick={() => choose(o.value)}
                  onKeyDown={(e) => {
                    const all = items();
                    const go = (n: number) => {
                      e.preventDefault();
                      all[(n + all.length) % all.length]?.focus();
                    };
                    if (e.key === "ArrowDown") go(i + 1);
                    else if (e.key === "ArrowUp") go(i - 1);
                    else if (e.key === "Home") go(0);
                    else if (e.key === "End") go(all.length - 1);
                    else if (e.key === "Tab") close();
                    else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
                      const starts = (el: HTMLElement) =>
                        (el.textContent ?? "").toLocaleLowerCase().startsWith(e.key.toLocaleLowerCase());
                      const next = [...all.slice(i + 1), ...all.slice(0, i + 1)].find(starts);
                      if (next) go(all.indexOf(next));
                    }
                  }}
                >
                  <span className="pickmenu-check" aria-hidden="true">
                    {o.value === value && <Icon name="check" size={16} />}
                  </span>
                  {o.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
