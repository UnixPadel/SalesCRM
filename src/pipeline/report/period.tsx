import { useId, useMemo } from "react";
import { Icon } from "../../components/ui";
import { useLang } from "../../i18n";
import { useReportParams } from "./reportParams";

export type Period = "all" | "month" | "30" | "custom";
export const DEFAULT_PERIOD: Period = "30";

const isPeriod = (v: string | null): v is Period => v === "all" || v === "month" || v === "30" || v === "custom";
const dayOf = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
const DAY_MS = 86_400_000;

/**
 * Raporların ortak dönemi: "Tümü / Bu ay / Son 30 gün / Özel aralık" → `YYYY-MM-DD` aralığı. Adreste durur, sekme
 * değişince korunur; adreste yoksa son 30 gün. Günler satış ekibinin saat dilimine göredir. Bitiş başlangıçtan önceyse
 * `invalid` doğrudur: istek atılmaz, alanlar ekranda kalır.
 */
export function usePeriod(timeZone: string) {
  const { params, patch } = useReportParams();
  const raw = params.get("period");
  const period: Period = isPeriod(raw) ? raw : DEFAULT_PERIOD;
  const from = dayOf(params.get("from"));
  const to = dayOf(params.get("to"));
  const day = useMemo(() => new Intl.DateTimeFormat("en-CA", { timeZone }), [timeZone]);
  const range = useMemo(() => {
    const now = new Date();
    if (period === "month") return { from: `${day.format(now).slice(0, 7)}-01`, to: day.format(now) };
    if (period === "30") return { from: day.format(new Date(now.getTime() - 29 * DAY_MS)), to: day.format(now) };
    if (period === "custom") return { from: from || null, to: to || null };
    return { from: null, to: null };
  }, [period, from, to, day]);
  const setPeriod = (p: Period) => {
    if (p !== "custom") return patch({ period: p === DEFAULT_PERIOD ? null : p, from: null, to: null });
    // Özel aralık, ekrandaki dönemden başlar; "Tümü"nden geçilirse son 30 günden.
    const now = new Date();
    patch({
      period: p,
      from: range.from ?? day.format(new Date(now.getTime() - 29 * DAY_MS)),
      to: range.to ?? day.format(now),
    });
  };
  return {
    period,
    setPeriod,
    from,
    setFrom: (v: string) => patch({ from: v }),
    to,
    setTo: (v: string) => patch({ to: v }),
    range,
    invalid: !!range.from && !!range.to && range.from > range.to,
    today: () => day.format(new Date()),
  };
}

export function PeriodFields({ label, p }: { label: string; p: ReturnType<typeof usePeriod> }) {
  const { t } = useLang();
  const hint = useId();
  // Bitiş başlangıçtan önce seçilemez (takvimde kapalı); elle yazılırsa alanların altında nedeni yazar.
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
