import { useEffect, useState, type ReactNode } from "react";
import { Button, Empty, Icon, Skeleton } from "../../components/ui";
import { useLang } from "../../i18n";
import type { ResponseReportDto, ResponseRowDto } from "../../modules/sales-pipeline/api/dto";
import { contactApi } from "../contact/contactApi";
import { useReference, useTeamNames } from "../hooks";
import { downloadCsv, toCsv } from "../list/csv";
import { Rate, useReportFormat } from "./format";
import { PeriodFields, usePeriod } from "./period";

const SOURCES = ["meta_form", "google_form", "web_form", "manual", "import"] as const;

/**
 * İlk yanıt süresi (A5, 2026-12-01): satışçı bazında ortalama ve ortanca süre, 24 saatte dönülen lead oranı. Süre
 * temasın sisteme girildiği gerçek saatten sunucuda hesaplanır; Excel ve eski sistem aktarımları dahil değildir.
 * Yönetici bütün ekibi, satışçı yalnız kendi satırını görür.
 */
export function ResponseReport() {
  const { t } = useLang();
  const { num, hours } = useReportFormat();
  const { ref } = useReference();
  const { nameOf } = useTeamNames();
  const p = usePeriod(ref?.timeZone ?? "Europe/Istanbul");
  const [source, setSource] = useState("");
  const [report, setReport] = useState<ResponseReportDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  const key = JSON.stringify({ ...p.range, source });

  useEffect(() => {
    let alive = true;
    const f = JSON.parse(key) as { from: string | null; to: string | null; source: string };
    const q = new URLSearchParams();
    if (f.from) q.set("from", f.from);
    if (f.to) q.set("to", f.to);
    if (f.source) q.set("source", f.source);
    contactApi
      .response(q)
      .then((r) => alive && (setReport(r), setError(null)))
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [key, tick]);

  const ownerName = (id: string | null) => (id === null ? t("common.pool") : nameOf(id));

  if (error) {
    return (
      <Empty title={t("reports.summary.loadError")}>
        <Button icon="refresh" onClick={() => setTick((x) => x + 1)}>
          {t("common.retry")}
        </Button>
      </Empty>
    );
  }

  const filtersRow = (
    <div className="sr-filters">
      <PeriodFields label={t("reports.summary.period")} p={p} />
      <label className="field">
        <span className="field-l">{t("board.filter.source")}</span>
        <select value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">{t("board.filter.allSources")}</option>
          {SOURCES.map((s) => (
            <option key={s} value={s}>
              {t(`source.${s}`)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  if (!report) {
    return (
      <div className="sr" aria-busy="true">
        {filtersRow}
        <Skeleton h={240} />
      </div>
    );
  }

  const cols = [
    t("reports.response.col.leads"),
    t("reports.response.col.responded"),
    t("reports.response.col.waiting"),
    t("reports.response.col.rate24"),
    t("reports.response.col.avg"),
    t("reports.response.col.median"),
  ];
  // Bekleyen sayısı oranın hemen yanında: 24 saati dolmamış lead orana girmez.
  const cells = (r: ResponseRowDto): ReactNode[] => [
    num(r.leads),
    num(r.responded),
    num(r.waiting),
    <Rate key="rate" rate={r.rate24} n={r.within24} of={r.eligible24} />,
    hours(r.avgHours),
    hours(r.medianHours),
  ];
  const exportCsv = () => {
    // CSV'de sayılar biçimsiz: saat 2 ondalık, oran 0–1 arası (Excel'de hesaplanabilsin).
    const raw = (r: ResponseRowDto) => [
      String(r.leads),
      String(r.responded),
      String(r.waiting),
      String(r.within24),
      String(r.eligible24),
      r.rate24 === null ? "" : String(r.rate24),
      r.avgHours === null ? "" : String(r.avgHours),
      r.medianHours === null ? "" : String(r.medianHours),
    ];
    const header = [
      t("list.col.owner"),
      t("reports.response.col.leads"),
      t("reports.response.col.responded"),
      t("reports.response.col.waiting"),
      t("reports.response.col.within24"),
      t("reports.response.col.eligible24"),
      t("reports.response.col.rate24"),
      `${t("reports.response.col.avg")} (${t("reports.response.hoursUnit")})`,
      `${t("reports.response.col.median")} (${t("reports.response.hoursUnit")})`,
    ];
    const rows = [
      ...report.rows.map((r) => [ownerName(r.ownerId), ...raw(r)]),
      [t("reports.summary.totalRow"), ...raw(report.total)],
    ];
    downloadCsv(`ilk-yanit-suresi-${p.today()}.csv`, toCsv(header, rows));
  };

  return (
    <div className="sr">
      {filtersRow}
      <p className="sr-scope">
        {t("reports.response.lede")}
        {report.scope.repScoped && ` · ${t("reports.response.repScope")}`}
      </p>
      <p className="field-h">
        <Icon name="info" size={14} /> {t("reports.response.note")}{" "}
        <button type="button" className="link-btn" onClick={exportCsv}>
          {t("reports.export")}
        </button>
      </p>
      {report.total.leads === 0 ? (
        <Empty title={t("reports.response.empty")} />
      ) : (
        <section aria-labelledby="rr-1">
          <h2 id="rr-1" className="sr-only">
            {t("reports.tab.response")}
          </h2>
          <div className="sr-wrap" tabIndex={0} role="region" aria-labelledby="rr-1">
            <table className="sr-tbl">
              <thead>
                <tr>
                  <th scope="col">{t("list.col.owner")}</th>
                  {cols.map((c) => (
                    <th key={c} scope="col">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr key={r.ownerId ?? "pool"} className={r.ownerId === null ? "pool" : ""}>
                    <th scope="row">{ownerName(r.ownerId)}</th>
                    {cells(r).map((c, i) => (
                      <td key={i} className="num">
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
                {report.rows.length > 1 && (
                  <tr className="total">
                    <th scope="row">{t("reports.summary.totalRow")}</th>
                    {cells(report.total).map((c, i) => (
                      <td key={i} className="num">
                        {c}
                      </td>
                    ))}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="field-h">{t("reports.response.rateNote")}</p>
        </section>
      )}
    </div>
  );
}
