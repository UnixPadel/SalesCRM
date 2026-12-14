import { type ReactNode } from "react";
import { Empty, Icon, Skeleton } from "../../components/ui";
import { usePhone } from "../../components/useMediaQuery";
import { useLang } from "../../i18n";
import type { ResponseRowDto } from "../../modules/sales-pipeline/api/dto";
import { contactApi } from "../contact/contactApi";
import { useReference, useTeamNames } from "../hooks";
import { downloadCsv, toCsv } from "../list/csv";
import { Rate, useReportFormat } from "./format";
import { PeriodFields, usePeriod } from "./period";
import { useReportParams } from "./reportParams";
import { NAME_SORT, NumLink, SortTh, useOwnerSort } from "./tableTools";
import { FilterRow, ReportGate, useReportData } from "./reportData";

const COLS = ["leads", "responded", "waiting", "rate24", "avg", "median"] as const;
/** Telefonda ekrana ilk sığan sütunlar sayfanın asıl cevabıdır: oran, süre, bekleyen. */
const PHONE_COLS = ["rate24", "median", "waiting", "leads", "responded", "avg"] as const;
type ColId = (typeof COLS)[number];
const SOURCES = ["meta_form", "google_form", "web_form", "manual", "import", "campaign_sheet"] as const;

/**
 * İlk yanıt süresi (A5, 2026-12-01): satışçı bazında ortalama ve ortanca süre, 24 saatte dönülen lead oranı. Süre
 * temasın sisteme girildiği gerçek saatten sunucuda hesaplanır; Excel ve eski sistem aktarımları dahil değildir.
 * Yönetici bütün ekibi, satışçı yalnız kendi satırını görür.
 */
export function ResponseReport() {
  const { t } = useLang();
  const { hours } = useReportFormat();
  const { ref } = useReference();
  const { nameOf } = useTeamNames();
  const cols: readonly ColId[] = usePhone() ? PHONE_COLS : COLS;
  const p = usePeriod(ref?.timeZone ?? "Europe/Istanbul");
  const { params, patch, query: fromQuery } = useReportParams();
  const source = params.get("source") ?? "";
  const query = new URLSearchParams();
  if (p.range.from) query.set("from", p.range.from);
  if (p.range.to) query.set("to", p.range.to);
  if (source) query.set("source", source);
  const data = useReportData(p.invalid ? null : query.toString(), contactApi.response);
  const { report } = data;

  const ownerName = (id: string | null) => (id === null ? t("common.pool") : nameOf(id));
  const { sorted, sort, toggle } = useOwnerSort<ResponseRowDto>(report?.rows ?? [], ownerName, {
    leads: (r) => r.leads,
    responded: (r) => r.responded,
    waiting: (r) => r.waiting,
    rate24: (r) => r.rate24,
    avg: (r) => r.avgHours,
    median: (r) => r.medianHours,
  });

  const filtersRow = (
    <FilterRow loading={data.loading}>
      <PeriodFields label={t("reports.summary.period")} p={p} />
      <label className="field">
        <span className="field-l">{t("board.filter.source")}</span>
        <select value={source} onChange={(e) => patch({ source: e.target.value })}>
          <option value="">{t("board.filter.allSources")}</option>
          {SOURCES.map((s) => (
            <option key={s} value={s}>
              {t(`source.${s}`)}
            </option>
          ))}
        </select>
      </label>
    </FilterRow>
  );
  const frame = (body: ReactNode) => (
    <div className="sr">
      {filtersRow}
      <ReportGate data={data} invalid={p.invalid} skeleton={<Skeleton h={240} />}>
        {body}
      </ReportGate>
    </div>
  );
  if (!report) return frame(null);

  const { from, to } = p.range;
  /** Sayının lead'lerini açar; liste raporla aynı tanımı uygular (`rsp`). */
  const listHref = (ownerId: string | null | undefined, rsp: "leads" | "responded" | "waiting", label: string) =>
    `#/list?${new URLSearchParams({
      from: "report",
      fromQuery,
      fromLabel: [t("reports.tab.response"), ...(ownerId === undefined ? [] : [ownerName(ownerId)]), label].join(" · "),
      ...(ownerId === undefined ? {} : { owner: ownerId ?? "pool" }),
      ...(from || to ? { f_created: `${from ?? ""}..${to ?? ""}` } : {}),
      ...(source ? { source } : {}),
      rsp,
    }).toString()}`;
  // Bekleyen sayısı oranın hemen yanında: 24 saati dolmamış lead orana girmez.
  const cells = (r: ResponseRowDto, ownerId: string | null | undefined) => {
    const who = ownerId === undefined ? t("reports.summary.totalRow") : ownerName(ownerId);
    const link = (rsp: "leads" | "responded" | "waiting", n: number) => {
      const label = t(`reports.response.col.${rsp}`);
      return <NumLink href={listHref(ownerId, rsp, label)} n={n} label={`${who}, ${label}`} />;
    };
    const cell: Record<ColId, ReactNode> = {
      leads: link("leads", r.leads),
      responded: link("responded", r.responded),
      waiting: link("waiting", r.waiting),
      rate24: <Rate rate={r.rate24} n={r.within24} of={r.eligible24} />,
      avg: hours(r.avgHours),
      median: hours(r.medianHours),
    };
    return cols.map((id) => (
      <td key={id} className="num">
        {cell[id]}
      </td>
    ));
  };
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
      ...sorted.map((r) => [ownerName(r.ownerId), ...raw(r)]),
      [t("reports.summary.totalRow"), ...raw(report.total)],
    ];
    downloadCsv(`ilk-yanit-suresi-${p.today()}.csv`, toCsv(header, rows));
  };

  return frame(
    <>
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
        <Empty title={t("reports.response.empty")} level={2} />
      ) : (
        <section aria-labelledby="rr-1">
          <h2 id="rr-1" className="sr-only">
            {t("reports.tab.response")}
          </h2>
          <div className="sr-wrap" tabIndex={0} role="region" aria-labelledby="rr-1">
            <table className="sr-tbl">
              <thead>
                <tr>
                  <SortTh id={NAME_SORT} label={t("list.col.owner")} sort={sort} onSort={toggle} />
                  {cols.map((id) => (
                    <SortTh key={id} id={id} label={t(`reports.response.col.${id}`)} sort={sort} onSort={toggle} />
                  ))}
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => (
                  <tr key={r.ownerId ?? "pool"} className={r.ownerId === null ? "pool" : ""}>
                    <th scope="row">{ownerName(r.ownerId)}</th>
                    {cells(r, r.ownerId)}
                  </tr>
                ))}
                {report.rows.length > 1 && (
                  <tr className="total">
                    <th scope="row">{t("reports.summary.totalRow")}</th>
                    {cells(report.total, undefined)}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="field-h">{t("reports.response.rateNote")}</p>
        </section>
      )}
    </>,
  );
}
