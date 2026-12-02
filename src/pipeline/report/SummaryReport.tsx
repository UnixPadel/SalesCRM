import { Fragment, useState, type ReactNode } from "react";
import { Empty, Icon, Skeleton, StatusTag } from "../../components/ui";
import { localeOf, useLang } from "../../i18n";
import type { OwnerRowDto, TrackingCountsDto } from "../../modules/sales-pipeline/api/dto";
import { useCrm } from "../../state/CrmContext";
import { contactApi } from "../contact/contactApi";
import { productNamesOf } from "../contact/trackingView";
import { useReference, useTeamNames } from "../hooks";
import { downloadCsv, toCsv } from "../list/csv";
import { THIN_LIMIT, useReportFormat } from "./format";
import { PeriodFields, usePeriod } from "./period";
import { useReportParams } from "./reportParams";
import { FilterRow, ReportGate, useReportData } from "./reportData";
import { drillDownHref, type CellSelector, type Metric, type ReportFilters } from "./drillDown";

const SCOPE_KEY = "unixcrm.v2.reportScope";
const rememberedScope = () => {
  try {
    return localStorage.getItem(SCOPE_KEY);
  } catch {
    return null;
  }
};

/**
 * Özet rapor (Faz 7g, D8; iş emri §5.5): Excel ÖZET RAPOR'un beş bölümü, aynı tanımlarla sunucuda hesaplanır.
 * Sıfır olmayan her sayı o lead'leri Lead listesinde açan bağlantıdır (noktalı alt çizgi; renk tek başına değil).
 */
export function SummaryReport() {
  const { t, lang } = useLang();
  const fmt = useReportFormat();
  const { isAdmin, user } = useCrm();
  const { ref } = useReference();
  const productName = productNamesOf(ref?.products);
  const { team, nameOf } = useTeamNames();

  const { params, patch, query: fromQuery } = useReportParams();
  const scope = (params.get("scope") ?? rememberedScope()) === "excel" ? "excel" : "all";
  const p = usePeriod(ref?.timeZone ?? "Europe/Istanbul");
  const source = params.get("source") ?? "";
  const campaign = params.get("campaign") ?? "";
  const owner = params.get("owner") ?? "";
  const [poolOpen, setPoolOpen] = useState(false);
  const filters: ReportFilters = {
    scope: scope === "excel" ? "excel" : null,
    source: source || null,
    campaign: campaign || null,
    from: p.range.from,
    to: p.range.to,
    owner: owner || null,
  };
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v) query.set(k, v);
  const data = useReportData(p.invalid ? null : query.toString(), contactApi.tracking);
  const { report } = data;

  const pickScope = (s: "all" | "excel") => {
    patch({ scope: s });
    try {
      localStorage.setItem(SCOPE_KEY, s);
    } catch {
      /* yalnız kolaylık */
    }
  };
  const pct = (r: number | null) => (r === null ? <span aria-label={t("reports.summary.na")}>–</span> : fmt.pct(r, 1));
  const dd = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleDateString(localeOf(lang), {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        })
      : "—";
  const ownerName = (id: string | null) => (id === null ? t("common.pool") : nameOf(id));
  /** Sıfır olmayan sayı bağlantıdır; sıfır düz metin. */
  const n = (value: number, sel: CellSelector, label: string): ReactNode =>
    value > 0 ? (
      <a className="drill" href={drillDownHref(filters, sel, label, fromQuery)}>
        {value.toLocaleString(localeOf(lang))}
      </a>
    ) : (
      <span className="zero">0</span>
    );

  const filtersRow = (
    <FilterRow loading={data.loading}>
      <div className="chips" role="group" aria-label={t("reports.summary.scope")}>
        <button type="button" className="chip hit" aria-pressed={scope === "all"} onClick={() => pickScope("all")}>
          {t("reports.summary.scopeAll", { n: report?.scope.counts.all ?? "…" })}
        </button>
        <button type="button" className="chip hit" aria-pressed={scope === "excel"} onClick={() => pickScope("excel")}>
          <Icon name="file" size={14} /> {t("reports.summary.scopeExcel", { n: report?.scope.counts.excel ?? "…" })}
        </button>
      </div>
      <PeriodFields label={t("reports.summary.period")} p={p} />
      <label className="field">
        <span className="field-l">{t("board.filter.source")}</span>
        <select value={source} onChange={(e) => patch({ source: e.target.value })}>
          <option value="">{t("board.filter.allSources")}</option>
          {(["meta_form", "google_form", "web_form", "manual", "import"] as const).map((s) => (
            <option key={s} value={s}>
              {t(`source.${s}`)}
            </option>
          ))}
        </select>
      </label>
      {user?.seesCampaign === true && (
        <label className="field">
          <span className="field-l">{t("answer.campaign")}</span>
          <select value={campaign} onChange={(e) => patch({ campaign: e.target.value })}>
            <option value="">{t("common.all")}</option>
            {[...new Set([...(campaign ? [campaign] : []), ...(report?.campaigns ?? [])])].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
      )}
      {isAdmin && (
        <label className="field">
          <span className="field-l">{t("board.filter.owner")}</span>
          <select value={owner} onChange={(e) => patch({ owner: e.target.value })}>
            <option value="">{t("board.filter.allOwners")}</option>
            <option value="pool">{t("common.pool")}</option>
            {team.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </FilterRow>
  );
  const skeleton = (
    <>
      <div className="sr-tiles">
        {Array.from({ length: 7 }, (_, i) => (
          <Skeleton key={i} h={96} />
        ))}
      </div>
      <Skeleton h={320} />
    </>
  );
  const frame = (body: ReactNode) => (
    <div className="sr">
      {filtersRow}
      <ReportGate data={data} invalid={p.invalid} skeleton={skeleton}>
        {body}
      </ReportGate>
    </div>
  );
  if (!report) return frame(null);

  const b = report.basics;
  const owners = [...report.byOwner].sort((x, y) =>
    x.ownerId === null ? 1 : y.ownerId === null ? -1 : ownerName(x.ownerId).localeCompare(ownerName(y.ownerId), "tr"),
  );
  const maxLead = Math.max(1, ...owners.map((r) => r.lead));
  const showLegacy = owners.some((r) => r.legacyNoContact > 0) || b.legacyNoContact > 0;
  const statusCodes = [...(ref?.customerStatuses.map((s) => s.code) ?? []), "none"];
  const tiles: { key: Metric; label: string; value: number; share?: number }[] = [
    { key: "total", label: t("reports.summary.total"), value: b.total },
    { key: "mailSent", label: t("reports.summary.mailSent"), value: b.mailSent, share: b.share.mailSent },
    {
      key: "whatsappSent",
      label: t("reports.summary.whatsappSent"),
      value: b.whatsappSent,
      share: b.share.whatsappSent,
    },
    {
      key: "neverReached",
      label: t("reports.summary.neverReached"),
      value: b.neverReached,
      share: b.share.neverReached,
    },
    { key: "replied", label: t("reports.summary.replied"), value: b.replied, share: b.share.replied },
    {
      key: "proposalGiven",
      label: t("reports.summary.proposalGiven"),
      value: b.proposalGiven,
      share: b.share.proposalGiven,
    },
    { key: "buyers", label: t("reports.summary.buyers"), value: b.buyers, share: b.share.buyers },
  ];
  const ownerCells = (r: TrackingCountsDto, sel: CellSelector, label: string) => (
    <>
      <td className="num">
        <span className="bar" style={{ inlineSize: `${(r.lead / maxLead) * 100}%` }} aria-hidden="true" />
        {n(r.lead, { ...sel, metric: "total" }, `${label} · ${t("reports.summary.col.lead")}`)}
      </td>
      <td className="num">
        {n(r.mailSent, { ...sel, metric: "mailSent" }, `${label} · ${t("reports.summary.col.mail")}`)}
      </td>
      <td className="num">
        {n(r.whatsappSent, { ...sel, metric: "whatsappSent" }, `${label} · ${t("reports.summary.col.wa")}`)}
      </td>
      <td className="num">
        {r.neverReached > 0 && <Icon name="warn" size={12} />}
        {n(r.neverReached, { ...sel, metric: "neverReached" }, `${label} · ${t("reports.summary.col.never")}`)}
      </td>
      {showLegacy && (
        <td className="num">
          {n(r.legacyNoContact, { ...sel, metric: "legacyNoContact" }, `${label} · ${t("summary.legacyShort")}`)}
        </td>
      )}
      <td className="num">
        {n(r.replied, { ...sel, metric: "replied" }, `${label} · ${t("reports.summary.col.replied")}`)}
      </td>
      <td className="num">
        {n(r.proposalGiven, { ...sel, metric: "proposalGiven" }, `${label} · ${t("reports.summary.col.proposal")}`)}
      </td>
      <td className="num">
        {n(r.buyers, { ...sel, metric: "buyers" }, `${label} · ${t("reports.summary.col.buyers")}`)}
      </td>
      {[r.reachRate, r.replyRate, r.proposalRate].map((x, i) => (
        <td
          key={i}
          className={"num" + (r.lead < THIN_LIMIT ? " is-thin" : "")}
          title={r.lead < THIN_LIMIT ? t("reports.thinHint") : undefined}
        >
          {pct(x)}
        </td>
      ))}
    </>
  );
  const exportCsv = () => {
    const rows: string[][] = [
      [t("reports.summary.s1")],
      ...tiles.map((x) => [x.label, String(x.value)]),
      [],
      [t("reports.summary.s2")],
      ...owners.map((r: OwnerRowDto) => [
        ownerName(r.ownerId),
        ...[
          r.lead,
          r.mailSent,
          r.whatsappSent,
          r.neverReached,
          r.legacyNoContact,
          r.replied,
          r.proposalGiven,
          r.buyers,
        ].map(String),
      ]),
      [],
      [t("reports.summary.s5")],
      ...report.byInstallTimeline.map((x) => [
        t(`answer.timeline.${x.timeline ?? "none"}`),
        ...[x.lead, x.neverReached, x.replied, x.proposalGiven].map(String),
      ]),
    ];
    downloadCsv(`ozet-rapor-${p.today()}.csv`, toCsv([t("reports.tab.summary")], rows));
  };

  return frame(
    <>
      <p className="sr-scope">
        {t("reports.summary.scopeLine", {
          n: b.total,
          first: dd(report.header.firstLeadAt),
          last: dd(report.header.lastLeadAt),
          today: dd(new Date().toISOString()),
        })}
        {scope === "excel" && ` · ${t("reports.summary.sameAsExcel")}`}
        {report.scope.repScoped && ` · ${t("reports.summary.repScope")}`}
      </p>
      <p className="field-h">
        <Icon name="info" size={14} /> {t("reports.summary.hint")}{" "}
        <button type="button" className="link-btn" onClick={exportCsv}>
          {t("reports.export")}
        </button>
      </p>

      {b.total === 0 ? (
        <Empty title={t("reports.summary.empty")} />
      ) : (
        <>
          <section aria-labelledby="sr-1">
            <h2 id="sr-1">{t("reports.summary.s1")}</h2>
            <div className="sr-tiles">
              {tiles.map((x) => (
                <div key={x.key} className="sr-tile">
                  <span className="sr-tl">{x.label}</span>
                  <span className="sr-tv">{n(x.value, { metric: x.key }, x.label)}</span>
                  {x.share !== undefined && (
                    <span className="sr-ts">{t("reports.summary.ofTotal", { pct: fmt.pct(x.share, 1) })}</span>
                  )}
                </div>
              ))}
            </div>
            {b.legacyNoContact > 0 && (
              <p className="field-h">
                {t("reports.summary.legacyNote", { n: b.legacyNoContact })}{" "}
                <a
                  className="drill"
                  href={drillDownHref(filters, { metric: "legacyNoContact" }, t("summary.legacyShort"), fromQuery)}
                >
                  {t("today.openList")}
                </a>
              </p>
            )}
          </section>

          <section aria-labelledby="sr-2">
            <h2 id="sr-2">{t("reports.summary.s2")}</h2>
            <div className="sr-wrap" tabIndex={0} role="region" aria-labelledby="sr-2">
              <table className="sr-tbl">
                <thead>
                  <tr>
                    <th scope="col">{t("list.col.owner")}</th>
                    <th scope="col">{t("reports.summary.col.lead")}</th>
                    <th scope="col">{t("reports.summary.col.mail")}</th>
                    <th scope="col">{t("reports.summary.col.wa")}</th>
                    <th scope="col">{t("reports.summary.col.never")}</th>
                    {showLegacy && <th scope="col">{t("summary.legacyShort")}</th>}
                    <th scope="col">{t("reports.summary.col.replied")}</th>
                    <th scope="col">{t("reports.summary.col.proposal")}</th>
                    <th scope="col">{t("reports.summary.col.buyers")}</th>
                    <th scope="col">{t("reports.summary.col.reachRate")}</th>
                    <th scope="col">{t("reports.summary.col.replyRate")}</th>
                    <th scope="col">{t("reports.summary.col.proposalRate")}</th>
                  </tr>
                </thead>
                <tbody>
                  {owners.map((r) => (
                    <Fragment key={r.ownerId ?? "pool"}>
                      <tr className={r.ownerId === null ? "pool" : ""}>
                        <th scope="row">
                          {r.ownerId === null && report.poolBreakdown.length > 0 ? (
                            <button
                              type="button"
                              className="link-btn"
                              aria-expanded={poolOpen}
                              onClick={() => setPoolOpen((v) => !v)}
                            >
                              <Icon name="chevron" size={12} className={poolOpen ? "" : "rot"} /> {t("common.pool")}
                            </button>
                          ) : (
                            ownerName(r.ownerId)
                          )}
                        </th>
                        {ownerCells(r, { owner: r.ownerId }, ownerName(r.ownerId))}
                      </tr>
                      {r.ownerId === null &&
                        poolOpen &&
                        report.poolBreakdown.map((x) => (
                          <tr key={`pb-${x.excelOwner ?? "none"}`} className="sub">
                            <th scope="row">↳ {x.excelOwner ?? t("reports.summary.noExcelOwner")}</th>
                            {ownerCells(
                              x,
                              { owner: null, excelOwner: x.excelOwner },
                              `${t("common.pool")} · ${x.excelOwner ?? "—"}`,
                            )}
                          </tr>
                        ))}
                    </Fragment>
                  ))}
                  <tr className="total">
                    <th scope="row">{t("reports.summary.totalRow")}</th>
                    {ownerCells(report.byOwnerTotal, {}, t("reports.summary.totalRow"))}
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="field-h">{t("reports.summary.s2note")}</p>
            {owners.some((r) => r.ownerId === null) && <p className="field-h">{t("reports.summary.poolNote")}</p>}
          </section>

          <section aria-labelledby="sr-3">
            <h2 id="sr-3">{t("reports.summary.s3")}</h2>
            <div className="sr-wrap" tabIndex={0} role="region" aria-labelledby="sr-3">
              <table className="sr-tbl">
                <thead>
                  <tr>
                    <th scope="col">{t("list.col.owner")}</th>
                    {statusCodes.map((c) => (
                      <th key={c} scope="col">
                        {t(`customerStatus.${c}`)}
                      </th>
                    ))}
                    <th scope="col">{t("reports.summary.totalRow")}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...report.statusByOwner]
                    .sort((x, y) =>
                      x.ownerId === null
                        ? 1
                        : y.ownerId === null
                          ? -1
                          : ownerName(x.ownerId).localeCompare(ownerName(y.ownerId), "tr"),
                    )
                    .map((r) => (
                      <tr key={r.ownerId ?? "pool"}>
                        <th scope="row">{ownerName(r.ownerId)}</th>
                        {statusCodes.map((c) => (
                          <td
                            key={c}
                            className={"num" + ((r.counts[c as keyof typeof r.counts] ?? 0) > 0 ? " strong" : "")}
                          >
                            {n(
                              r.counts[c as keyof typeof r.counts] ?? 0,
                              { owner: r.ownerId, status: c },
                              `${ownerName(r.ownerId)} · ${t(`customerStatus.${c}`)}`,
                            )}
                          </td>
                        ))}
                        <td className="num">{n(r.total, { owner: r.ownerId }, ownerName(r.ownerId))}</td>
                      </tr>
                    ))}
                  <tr className="total">
                    <th scope="row">{t("reports.summary.totalRow")}</th>
                    {statusCodes.map((c) => (
                      <td key={c} className="num">
                        {n(
                          report.statusTotal.counts[c as keyof typeof report.statusTotal.counts] ?? 0,
                          { status: c },
                          t(`customerStatus.${c}`),
                        )}
                      </td>
                    ))}
                    <td className="num">{n(report.statusTotal.total, {}, t("reports.summary.totalRow"))}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="sr-4">
            <h2 id="sr-4">{t("reports.summary.s4")}</h2>
            <div className="sr-wrap" tabIndex={0} role="region" aria-labelledby="sr-4">
              <table className="sr-tbl">
                <thead>
                  <tr>
                    <th scope="col">{t("reports.summary.col.product")}</th>
                    <th scope="col">{t("reports.summary.col.preferred")}</th>
                    <th scope="col">{t("reports.summary.col.inProposals")}</th>
                    <th scope="col">{t("reports.summary.col.shareProposals")}</th>
                    <th scope="col">{t("reports.summary.col.inBuyers")}</th>
                    <th scope="col">{t("reports.summary.col.totalQty")}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.products.map((p) => {
                    const name = productName(p.productId);
                    return (
                      <tr key={p.productId}>
                        <th scope="row">{name}</th>
                        <td className="num">{n(p.preferred, { product: p.productId }, name)}</td>
                        <td className="num">
                          {n(
                            p.amongProposals,
                            { product: p.productId, within: "proposal" },
                            `${name} · ${t("reports.summary.col.inProposals")}`,
                          )}
                        </td>
                        <td className="num">{pct(p.shareOfProposals)}</td>
                        <td className="num">
                          {n(
                            p.amongBuyers,
                            { product: p.productId, within: "buyer" },
                            `${name} · ${t("reports.summary.col.inBuyers")}`,
                          )}
                        </td>
                        <td className="num">{p.totalQty}</td>
                      </tr>
                    );
                  })}
                  {!report.products.length && (
                    <tr>
                      <td colSpan={6} className="muted">
                        {t("reports.summary.noProducts")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="field-h">
              {t("reports.summary.closing")}{" "}
              {n(report.closingPotential, { closing: true }, t("answer.site.covered_court"))}
            </p>
          </section>

          <section aria-labelledby="sr-5">
            <h2 id="sr-5">{t("reports.summary.s5")}</h2>
            <p className="sr-lede">{t("reports.summary.s5note")}</p>
            <div className="sr-wrap" tabIndex={0} role="region" aria-labelledby="sr-5">
              <table className="sr-tbl">
                <thead>
                  <tr>
                    <th scope="col">{t("answer.installTimeline")}</th>
                    <th scope="col">{t("reports.summary.col.lead")}</th>
                    <th scope="col">{t("reports.summary.col.never")}</th>
                    {showLegacy && <th scope="col">{t("summary.legacyShort")}</th>}
                    <th scope="col">{t("reports.summary.col.replied")}</th>
                    <th scope="col">{t("reports.summary.col.proposal")}</th>
                    <th scope="col">{t("reports.summary.col.neverRate")}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byInstallTimeline.map((x) => {
                    const label = t(`answer.timeline.${x.timeline ?? "none"}`);
                    const sel = { timeline: x.timeline };
                    return (
                      <tr key={x.timeline ?? "none"}>
                        <th scope="row">
                          {x.timeline === "m0_3" ? (
                            <StatusTag tone="warn" icon="flame">
                              {label} · {t("hot.short")}
                            </StatusTag>
                          ) : (
                            label
                          )}
                          {x.timeline === "m0_3" && x.neverReached > 0 && (
                            <span className="inline-warn">
                              <Icon name="warn" size={12} /> {t("reports.summary.hotWarn", { n: x.neverReached })}
                            </span>
                          )}
                        </th>
                        <td className="num">{n(x.lead, sel, label)}</td>
                        <td className="num">
                          {n(
                            x.neverReached,
                            { ...sel, metric: "neverReached" },
                            `${label} · ${t("reports.summary.col.never")}`,
                          )}
                        </td>
                        {showLegacy && (
                          <td className="num">
                            {n(
                              x.legacyNoContact,
                              { ...sel, metric: "legacyNoContact" },
                              `${label} · ${t("summary.legacyShort")}`,
                            )}
                          </td>
                        )}
                        <td className="num">
                          {n(
                            x.replied,
                            { ...sel, metric: "replied" },
                            `${label} · ${t("reports.summary.col.replied")}`,
                          )}
                        </td>
                        <td className="num">
                          {n(
                            x.proposalGiven,
                            { ...sel, metric: "proposalGiven" },
                            `${label} · ${t("reports.summary.col.proposal")}`,
                          )}
                        </td>
                        <td className="num">{pct(x.neverRate)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>,
  );
}
