import { Icon } from "../../components/ui";
import { localeOf, useLang } from "../../i18n";
import { useReportFormat } from "./format";
import { useReportParams } from "./reportParams";

/**
 * Lead listesini açan sayı. Sıfır düz yazıdır. Ekran okuyucu sayının ne olduğunu da okur: "Salah, gecikmiş işi olan
 * lead: 3". Dokunma alanı bütün hücre ya da kutudur (`.drill::after`).
 */
export function NumLink({ href, n, label }: { href: string | null; n: number; label: string }) {
  const { num } = useReportFormat();
  if (n === 0) return <span className="zero">0</span>;
  if (!href) return <>{num(n)}</>;
  return (
    <a className="drill" href={href} aria-label={`${label}: ${num(n)}`}>
      {num(n)}
    </a>
  );
}

export interface SortState {
  id: string;
  desc: boolean;
}

export const NAME_SORT = "name";

/**
 * Tablo sıralaması: açılışta ada göre (bütün raporlarda aynı kişi sırası), başlığa basınca o sütuna göre büyükten
 * küçüğe, bir daha basınca tersi. Ortak havuz (`null`) her zaman sondadır. Sıra adrestedir (`key`): listeden rapora
 * dönünce aynı kalır.
 */
export function useOwnerSort<R extends { ownerId: string | null }>(
  rows: readonly R[],
  nameOf: (id: string | null) => string,
  values: Record<string, (r: R) => number | null>,
  key = "sort",
) {
  const { lang } = useLang();
  const { params, patch } = useReportParams();
  const [rawId = "", dir] = (params.get(key) ?? "").split(".");
  const sort: SortState =
    rawId === NAME_SORT || values[rawId] ? { id: rawId, desc: dir === "desc" } : { id: NAME_SORT, desc: false };
  const locale = localeOf(lang);
  const byName = (a: R, b: R) => nameOf(a.ownerId).localeCompare(nameOf(b.ownerId), locale);
  const value = values[sort.id];
  const sorted = [...rows].sort((a, b) => {
    if (a.ownerId === null || b.ownerId === null) return a.ownerId === b.ownerId ? 0 : a.ownerId === null ? 1 : -1;
    if (!value) return sort.desc ? byName(b, a) : byName(a, b);
    // Hesaplanamayan ("—") satırlar yöne bakmadan sonda kalır.
    const x = value(a);
    const y = value(b);
    if (x === null || y === null) return x === y ? byName(a, b) : x === null ? 1 : -1;
    return (sort.desc ? y - x : x - y) || byName(a, b);
  });
  const toggle = (id: string) => {
    const desc = sort.id === id ? !sort.desc : id !== NAME_SORT;
    patch({ [key]: id === NAME_SORT && !desc ? null : `${id}.${desc ? "desc" : "asc"}` });
  };
  return { sorted, sort, toggle };
}

/** Sıralanabilen sütun başlığı; yön ok simgesiyle ve `aria-sort` ile söylenir. */
export function SortTh({
  id,
  label,
  sort,
  onSort,
  rowSpan,
  sub,
  className,
}: {
  id: string;
  label: string;
  sort: SortState;
  onSort: (id: string) => void;
  rowSpan?: number;
  /** Başlığın altında küçük ek bilgi (ör. ortalamanın süresi). */
  sub?: string;
  className?: string;
}) {
  const on = sort.id === id;
  return (
    <th
      scope="col"
      rowSpan={rowSpan}
      className={className}
      aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined}
    >
      <button type="button" className="sort-btn" onClick={() => onSort(id)}>
        {sub ? (
          <span>
            {label} <small className="th-sub">{sub}</small>
          </span>
        ) : (
          label
        )}
        <Icon name="chevron" size={12} className={"sort-ic" + (on ? " on" : "") + (on && !sort.desc ? " up" : "")} />
      </button>
    </th>
  );
}
