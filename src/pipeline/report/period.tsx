import { useMemo, useState } from "react";
import { useLang } from "../../i18n";

export type Period = "all" | "month" | "30" | "custom";

/**
 * Rapor dönem süzgeci (A4/A5 raporları): "Tümü / Bu ay / Son 30 gün / Özel aralık" → `YYYY-MM-DD` aralığı. Günler satış
 * ekibinin saat dilimine göredir (Özet rapordaki dönüşümle aynı).
 */
export function usePeriod(timeZone: string, initial: Period = "all") {
  const [period, setPeriod] = useState<Period>(initial);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const day = useMemo(() => new Intl.DateTimeFormat("en-CA", { timeZone }), [timeZone]);
  const range = useMemo(() => {
    const now = new Date();
    if (period === "month") return { from: `${day.format(now).slice(0, 7)}-01`, to: day.format(now) };
    if (period === "30") return { from: day.format(new Date(now.getTime() - 29 * 86_400_000)), to: day.format(now) };
    if (period === "custom") return { from: from || null, to: to || null };
    return { from: null, to: null };
  }, [period, from, to, day]);
  return { period, setPeriod, from, setFrom, to, setTo, range, today: () => day.format(new Date()) };
}

export function PeriodFields({ label, p }: { label: string; p: ReturnType<typeof usePeriod> }) {
  const { t } = useLang();
  return (
    <>
      <label className="field">
        <span className="field-l">{label}</span>
        <select value={p.period} onChange={(e) => p.setPeriod(e.target.value as Period)}>
          <option value="all">{t("history.range.all")}</option>
          <option value="month">{t("reports.summary.thisMonth")}</option>
          <option value="30">{t("history.range.30")}</option>
          <option value="custom">{t("reports.summary.custom")}</option>
        </select>
      </label>
      {p.period === "custom" && (
        <>
          <label className="field">
            <span className="field-l">{t("reports.summary.from")}</span>
            <input type="date" value={p.from} onChange={(e) => p.setFrom(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-l">{t("reports.summary.to")}</span>
            <input type="date" value={p.to} onChange={(e) => p.setTo(e.target.value)} />
          </label>
        </>
      )}
    </>
  );
}
