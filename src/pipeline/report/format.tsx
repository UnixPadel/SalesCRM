import { useEffect, useRef, type ReactNode } from "react";
import { localeOf, useLang } from "../../i18n";

/** Bu sayının altındaki grupta oran "az veri" diye işaretlenir: tek lead oranı çok değiştirir. */
export const THIN_LIMIT = 5;

/** Raporların ortak sayı biçimleri: sayı, yüzde (dile göre %50 / 50%), süre (1 saatin altı dakika). */
export function useReportFormat() {
  const { t, lang } = useLang();
  const locale = localeOf(lang);
  const num = (n: number, digits = 0) => n.toLocaleString(locale, { maximumFractionDigits: digits });
  const pct = (r: number | null, digits = 0) =>
    r === null ? "—" : new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: digits }).format(r);
  const hours = (h: number | null) => {
    if (h === null) return "—";
    const min = Math.round(h * 60);
    if (min >= 60) return t("reports.response.hours", { n: num(h, 1) });
    return t("reports.response.minutes", { n: min < 1 ? "<1" : num(min) });
  };
  return { num, pct, hours };
}

/** Küçük grup notu; anlamı rengi değil yazısı taşır. */
export function Thin() {
  const { t } = useLang();
  return (
    <small className="thin" title={t("reports.thinHint")}>
      {t("reports.thin")}
    </small>
  );
}

/** Oran her zaman kaç lead'e dayandığıyla birlikte: "%100 · 2/2"; 5'ten az lead'de soluk ve "az veri". */
export function Rate({ rate, n, of }: { rate: number | null; n: number; of: number }) {
  const { num, pct } = useReportFormat();
  if (rate === null) return <>—</>;
  const thin = of < THIN_LIMIT;
  return (
    <span className={"rate" + (thin ? " is-thin" : "")}>
      <span>
        {pct(rate)}{" "}
        <span className="rate-n">
          · {num(n)}/{num(of)}
        </span>
      </span>
      {thin && <Thin />}
    </span>
  );
}

/** Kartın hangi zamana baktığı: "Şu an", "Bu hafta", "Tüm zamanlar"… Üstteki dönem süzgeci bunları değiştirmez. */
export function WhenTag({ children }: { children: ReactNode }) {
  return <span className="when-tag">{children}</span>;
}

/**
 * Dar ekranda yana kayan zaman grafiği en yeni sütunda açılır (sağdan sola dillerde de). Geniş ekranda kayacak yer
 * yoktur, hiçbir şey yapmaz.
 */
export function useNewestFirst(count: number) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const el = list.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    el.scrollLeft = getComputedStyle(el).direction === "rtl" ? -el.scrollWidth : el.scrollWidth;
  }, [count]);
  return list;
}
