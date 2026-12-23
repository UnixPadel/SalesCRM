import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useLang } from "../../i18n";
import type { ChoiceLook } from "../choiceLook";
import { ToneMenu, type ToneOption } from "../ToneMenu";

export interface PickOption {
  value: string;
  label: string;
  /** Art arda gelen aynı gruplu seçenekler bir `<optgroup>` içinde çizilir (ör. Satışçılar / Yöneticiler). */
  group?: string;
  /** Renk ve simge: bütün seçeneklerde varsa yerel liste yerine renkli menü açılır (aşama, müşteri durumu). */
  look?: ChoiceLook;
}

const isTone = (o: PickOption): o is ToneOption => o.look !== undefined;

/** Seçenekleri art arda gelen grup adına göre böler; grupsuz seçenekler tek başına kalır. */
function runs(options: PickOption[]): { group?: string; items: PickOption[] }[] {
  const out: { group?: string; items: PickOption[] }[] = [];
  for (const o of options) {
    const last = out[out.length - 1];
    if (last && o.group !== undefined && last.group === o.group) last.items.push(o);
    else out.push({ group: o.group, items: [o] });
  }
  return out;
}

/**
 * Tek değerli hücre: tıklanınca yerinde yerel `<select>` açılır, seçince kaydeder. Kutu yalnız açık hücrede vardır
 * (yüzlerce satırda DOM şişmez) ve durum burada kalır (tablo yeniden çizilmez). Yerel liste tablo kenarında kesilmez;
 * klavye, dokunmatik ve sağdan sola tarayıcıdan gelir. `showPicker` yoksa kutu odaklı kalır, kullanıcı açar.
 * Seçeneklerin rengi ve simgesi varsa yerel liste yerine `ToneMenu` açılır.
 */
export function PickCell({
  column,
  leadName,
  state,
  value,
  options,
  menu = false,
  onPick,
  children,
}: {
  column: string;
  leadName: string;
  /** Şu anki değerin okunur hâli. */
  state: string;
  value: string;
  /** Yalnız açılınca hesaplanır (ülke listesi uzun). */
  options: () => PickOption[];
  /** Seçenekler renkli menüde açılır; ekran okuyucu bunu menü açılmadan duyurur. */
  menu?: boolean;
  onPick: (value: string) => unknown;
  children: ReactNode;
}) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const select = useRef<HTMLSelectElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  useLayoutEffect(() => {
    if (open) {
      select.current?.focus();
      try {
        select.current?.showPicker();
      } catch {
        /* desteklemeyen tarayıcıda kutu odaklı kalır */
      }
    } else if (refocus.current) {
      refocus.current = false;
      button.current?.focus();
    }
  }, [open]);

  // Dışarı tıklama: odak kaybı her zaman gelmez (pencere odakta değilken ya da yerel liste kapanırken).
  useEffect(() => {
    // Renkli menü dış tıklamayı kendisi izler.
    if (!open || !select.current) return;
    const away = (e: PointerEvent) => {
      if (e.target !== select.current) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const close = (focusBack: boolean) => {
    refocus.current = focusBack;
    setOpen(false);
  };

  const pick = (next: string) => {
    setBusy(true);
    void Promise.resolve(onPick(next)).finally(() => setBusy(false));
  };
  const list = open ? options() : [];
  const tones = list.length > 0 && list.every(isTone) ? list : null;

  // Kutu hücrenin üstüne biner, içerik yerinde kalır: sütun genişliği değişmez, büyük tablo yeniden dizilmez.
  return (
    <>
      <button
        ref={button}
        type="button"
        className="ll-cell"
        title={t("list.cell.editTip", { column })}
        aria-label={t("list.cell.edit", { column, state, name: leadName })}
        aria-haspopup={menu ? "menu" : "listbox"}
        aria-expanded={open}
        aria-busy={busy || undefined}
        onClick={() => !busy && setOpen((o) => !o)}
      >
        {children}
      </button>
      {tones && (
        <ToneMenu
          anchor={button}
          label={`${column}: ${leadName}`}
          options={tones}
          value={value}
          onPick={(next) => next !== value && pick(next)}
          onClose={() => setOpen(false)}
        />
      )}
      {open && !tones && (
        <select
          ref={select}
          className="ll-pick"
          aria-label={`${column}: ${leadName}`}
          value={value}
          onBlur={() => close(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close(true);
            }
          }}
          onChange={(e) => {
            const next = e.target.value;
            close(true);
            pick(next);
          }}
        >
          {runs(list).map((r) => {
            const items = r.items.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ));
            return r.group === undefined ? (
              items
            ) : (
              <optgroup key={`g:${r.group}`} label={r.group}>
                {items}
              </optgroup>
            );
          })}
        </select>
      )}
    </>
  );
}
