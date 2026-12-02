import { useId, useMemo, useState } from "react";
import { Icon } from "../../components/ui";
import { useLang } from "../../i18n";

export type Period = "all" | "month" | "30" | "custom";

/**
 * Rapor dönem süzgeci (A4/A5 raporları): "Tümü / Bu ay / Son 30 gün / Özel aralık" → `YYYY-MM-DD` aralığı. Günler satış
 * ekibinin saat dilimine göredir. Bitiş başlangıçtan önceyse `invalid` doğrudur: istek atılmaz, alanlar ekranda kalır.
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
  const invalid = !!range.from && !!range.to && range.from > range.to;
  return { period, setPeriod, from, setFrom, to, setTo, range, invalid, today: () => day.format(new Date()) };
}

export function PeriodFields({ label, p }: { label: string; p: ReturnType<typeof usePeriod> }) {
  const { t } = useLang();
  const hint = useId();
  // Bitiş başlangıçtan önce seçilemez (takvimde kapalı); elle yazılırsa alanın altında nedeni yazar.
  const bad = p.invalid ? { "aria-invalid": true, "aria-describedby": hint } : {};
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
            <input
              type="date"
              value={p.from}
              max={p.to || undefined}
              {...bad}
              onChange={(e) => p.setFrom(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-l">{t("reports.summary.to")}</span>
            <input
              type="date"
              value={p.to}
              min={p.from || undefined}
              {...bad}
              onChange={(e) => p.setTo(e.target.value)}
            />
          </label>
          {p.invalid && (
            <p id={hint} className="sr-invalid" role="alert">
              <Icon name="warn" size={16} /> {t("reports.period.invalid")}
            </p>
          )}
        </>
      )}
    </>
  );
}
