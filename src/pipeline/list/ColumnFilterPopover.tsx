import { useEffect, useId, useRef, useState } from "react";
import { Button, Icon } from "../../components/ui";
import { useLang } from "../../i18n";
import { FilterValue } from "./FilterValue";
import type { ColumnDef } from "./listColumns";
import type { ValueCount } from "./listFilter";

/** Sıralama düğmelerinin yazısı: [artan, azalan]. */
const SORT_LABELS = {
  text: ["list.sortAsc", "list.sortDesc"],
  date: ["list.sortOldest", "list.sortNewest"],
  number: ["list.sortLow", "list.sortHigh"],
  order: ["list.sortListed", "list.sortReversed"],
} as const;

const EDGE = 8;
const MIN_HEIGHT = 240;

/** Menüyü listenin görünen alanında tutar: sağ (Arapçada sol) kenarda içeri kaydırır, altta yer azsa kısaltır. */
function keepInView(d: HTMLDialogElement) {
  d.style.marginInlineStart = "";
  const area = d.closest(".page");
  if (!area) return;
  const box = area.getBoundingClientRect();
  const left = box.left + area.clientLeft;
  const at = d.getBoundingClientRect();
  const over =
    document.documentElement.dir === "rtl" ? left + EDGE - at.left : at.right - (left + area.clientWidth - EDGE);
  if (over > 0) d.style.marginInlineStart = `${-over}px`;
  const room = box.top + area.clientHeight - EDGE - at.top;
  d.style.setProperty("--pop-room", `${Math.max(MIN_HEIGHT, room)}px`);
}

/**
 * Excel otomatik süzgeci gibi başlık menüsü (iş emri §5.4, [U-I11]): sırala, tablodaki simgesiyle sayılı değer
 * listesi ("Evet (91)"), 8'den çok değerde arama, Uygula / Temizle. Modal olmayan `<dialog>`; Esc ve dış tıklama kapatır, odak düğmeye döner.
 * Odaklı başlıkta Alt+↓ açar. İçerik yalnız menü açıkken sayfadadır: 30 sütunun listesi satır kadar yer tutuyordu.
 */
export function ColumnFilterPopover({
  col,
  label,
  counts: readCounts,
  selected,
  text,
  sort,
  onApply,
  onSort,
}: {
  col: ColumnDef;
  label: string;
  /** Değerler ve sayıları; yalnız menü açılınca hesaplanır. */
  counts: () => ValueCount[];
  selected: ReadonlySet<string> | undefined;
  text: string | undefined;
  sort: "asc" | "desc" | null;
  onApply: (v: { values?: string[] | null; text?: string | null }) => void;
  onSort: (dir: "asc" | "desc") => void;
}) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const dlg = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [counts, setCounts] = useState<ValueCount[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [draftText, setDraftText] = useState("");
  const filtered = selected !== undefined || (text !== undefined && text !== "");

  const show = () => {
    const now = col.kind === "values" ? readCounts() : [];
    setCounts(now);
    setPicked(new Set(selected ?? now.map((c) => c.value)));
    setDraftText(text ?? "");
    setQuery("");
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    btn.current?.focus();
  };
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (open && !d.open) {
      d.show();
      keepInView(d);
      d.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
    }
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!dlg.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (e.preventDefault(), close());
    const resized = () => dlg.current && keepInView(dlg.current);
    window.addEventListener("resize", resized);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("resize", resized);
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const visible = counts.filter(
    (c) => !query || c.label.toLocaleLowerCase("tr").includes(query.toLocaleLowerCase("tr")),
  );
  const all = counts.length > 0 && counts.every((c) => picked.has(c.value));
  // Hiçbir değer seçili değilken süzgeç bütün listeyi gösterirdi; Uygula beklemeye geçer.
  const nothing = col.kind === "values" && picked.size === 0;
  const [ascLabel, descLabel] = SORT_LABELS[col.sortAs ?? "text"];
  const apply = () => {
    if (col.kind === "text") onApply({ text: draftText.trim() || null });
    else onApply({ values: all ? null : [...picked] });
    close();
  };

  return (
    <span className="th-f">
      <button
        ref={btn}
        type="button"
        className={"th-btn" + (filtered ? " on" : "")}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${t("list.filterMenu")}${filtered ? ` (${t("list.filtered")})` : ""}`}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (e.altKey && e.key === "ArrowDown") {
            e.preventDefault();
            show();
          }
        }}
      >
        <Icon name="chevron" size={14} />
        {filtered && <span className="th-dot" aria-hidden="true" />}
      </button>
      <dialog ref={dlg} className="th-pop" aria-labelledby={titleId}>
        {open && (
          <>
            <p className="sr-only" id={titleId}>
              {label}
            </p>
            <div className="th-sort">
              <button
                type="button"
                className={"menu-item" + (sort === "asc" ? " on" : "")}
                aria-pressed={sort === "asc"}
                onClick={() => (onSort("asc"), close())}
              >
                {t(ascLabel)}
                {sort === "asc" && <Icon name="check" size={16} />}
              </button>
              <button
                type="button"
                className={"menu-item" + (sort === "desc" ? " on" : "")}
                aria-pressed={sort === "desc"}
                onClick={() => (onSort("desc"), close())}
              >
                {t(descLabel)}
                {sort === "desc" && <Icon name="check" size={16} />}
              </button>
            </div>
            {col.kind === "text" ? (
              <label className="field">
                <span className="field-l">{t("list.contains")}</span>
                <input
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && apply()}
                />
              </label>
            ) : (
              <>
                {counts.length > 8 && (
                  <input
                    className="th-search"
                    type="search"
                    aria-label={t("common.search")}
                    placeholder={t("common.search")}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                )}
                <label className="th-opt th-all">
                  <input
                    type="checkbox"
                    checked={all}
                    ref={(el) => {
                      if (el) el.indeterminate = !all && picked.size > 0;
                    }}
                    onChange={(e) => setPicked(new Set(e.target.checked ? counts.map((c) => c.value) : []))}
                  />
                  {t("list.selectAll")}
                </label>
                <div className="th-list">
                  {visible.map((c) => (
                    <label key={c.value} className="th-opt">
                      <input
                        type="checkbox"
                        checked={picked.has(c.value)}
                        onChange={(e) => {
                          const n = new Set(picked);
                          if (e.target.checked) n.add(c.value);
                          else n.delete(c.value);
                          setPicked(n);
                        }}
                      />
                      <span className="th-v">
                        <FilterValue col={col.id} value={c.value} label={c.label} />
                      </span>
                      <span className="th-n">({c.count})</span>
                    </label>
                  ))}
                  {!visible.length && <p className="th-none">{t("list.filterNoMatch")}</p>}
                </div>
              </>
            )}
            <div className="th-acts">
              <Button
                size="sm"
                onClick={() => {
                  onApply(col.kind === "text" ? { text: null } : { values: null });
                  close();
                }}
              >
                {t("list.clear")}
              </Button>
              <Button size="sm" variant="pri" onClick={apply} disabled={nothing}>
                {t("list.apply")}
              </Button>
            </div>
          </>
        )}
      </dialog>
    </span>
  );
}
