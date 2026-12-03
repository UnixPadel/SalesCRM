import { type ReactNode } from "react";
import { Button, Icon, Skeleton, StatusTag, eur } from "../../components/ui";
import { localeOf, useLang } from "../../i18n";
import type { MailTrendDto } from "../../modules/mail-activity/api/dto";
import type { TeamCountsDto, TeamOwnerRowDto } from "../../modules/sales-pipeline/api/dto";
import { useDisplayCurrency } from "../../state/currency";
import { adminApi } from "../admin/adminApi";
import { contactApi } from "../contact/contactApi";
import { useReference, useTeamNames } from "../hooks";
import { downloadCsv, toCsv } from "../list/csv";
import { WhenTag, useNewestFirst } from "./format";
import { LeadIntake } from "./LeadIntake";
import { PeriodFields, usePeriod } from "./period";
import { useReportParams } from "./reportParams";
import { NAME_SORT, NumLink, SortTh, useOwnerSort } from "./tableTools";
import { FilterRow, ReportGate, useReportData } from "./reportData";

const OPEN_STAGES = "NEW,CONTACTED,QUALIFIED,PROPOSAL";
const MODES = ["received", "open"] as const;
type Mode = (typeof MODES)[number];
const loadTrend = () => adminApi.mailTrend();

/**
 * Ekip (2026-12-01, yalnız yönetici ve görüntüleyici): dört gösterge, satışçı karnesi, lead dağılımı ve kişi başı
 * ortalama, haftalık gönderilen mail ve haftalık lead akışı. Her kart tek soruyu yanıtlar; dönem süzgeci yalnız "dönem" ölçülerini
 * etkiler (gelen lead, kazanılan), haftalık kartlar sabit penceredir. Mail kartı ayrı istekle yüklenir: taranamazsa
 * sayfanın geri kalanı yine görünür.
 */
export function TeamReport() {
  const { t, lang } = useLang();
  // Kazanılan tutarlar görünüm para biriminde; değişince yeniden çizilir.
  useDisplayCurrency();
  const { ref } = useReference();
  const { nameOf } = useTeamNames();
  const p = usePeriod(ref?.timeZone ?? "Europe/Istanbul");
  const { params, patch, query: fromQuery } = useReportParams();
  const mode: Mode = params.get("mode") === "open" ? "open" : "received";
  const query = new URLSearchParams();
  if (p.range.from) query.set("from", p.range.from);
  if (p.range.to) query.set("to", p.range.to);
  const data = useReportData(p.invalid ? null : query.toString(), contactApi.team);
  const { report } = data;
  const mail = useReportData("", loadTrend);
  const trend = mail.report;
  const trendFailed = !!mail.error;

  const ownerName = (id: string | null) => (id === null ? t("common.pool") : nameOf(id));
  const {
    sorted: scoreRows,
    sort,
    toggle,
  } = useOwnerSort<TeamOwnerRowDto>(report?.rows ?? [], ownerName, {
    open: (r) => r.open,
    never: (r) => r.neverReached,
    overdue: (r) => r.overdue,
    contacts: (r) => r.weekContacts,
    won: (r) => r.wonEur || r.won,
  });

  const num = (n: number, digits = 0) => n.toLocaleString(localeOf(lang), { maximumFractionDigits: digits });
  const weekLabel = (iso: string) =>
    new Date(iso).toLocaleDateString(localeOf(lang), { day: "numeric", month: "short", timeZone: "Europe/Istanbul" });

  const filtersRow = (
    <FilterRow loading={data.loading}>
      <PeriodFields label={t("reports.team.card.grp.period")} p={p} />
    </FilterRow>
  );

  const skeleton = (
    <>
      <div className="kpis">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} h={96} />
        ))}
      </div>
      <Skeleton h={240} />
      <Skeleton h={240} />
    </>
  );
  const frame = (body: ReactNode) => (
    <div className="sr team">
      {filtersRow}
      <ReportGate data={data} invalid={p.invalid} skeleton={skeleton}>
        {body}
      </ReportGate>
    </div>
  );
  if (!report) return frame(null);

  const { kpis, thresholds } = report;
  /** Lead listesine iniş: aynı tanımla süzülmüş liste; `owner` undefined = bütün sorumlular (toplam satırı). */
  const listHref = (owner: string | null | undefined, label: string, extra: Record<string, string> = {}) =>
    `#/list?${new URLSearchParams({
      from: "report",
      fromTab: "team",
      fromQuery,
      fromLabel: [t("reports.tab.team"), ...(owner === undefined ? [] : [ownerName(owner)]), label].join(" · "),
      ...(owner === undefined ? {} : { owner: owner ?? "pool" }),
      ...extra,
    }).toString()}`;
  const periodFilter: Record<string, string> =
    report.scope.from || report.scope.to ? { f_created: `${report.scope.from ?? ""}..${report.scope.to ?? ""}` } : {};

  // ---- Dağılım ----
  const avg = mode === "received" ? kpis.receivedPerRep : kpis.openPerRep;
  const valueOf = (c: TeamCountsDto) => (mode === "received" ? c.received : c.open);
  const byName = (a: { ownerId: string }, b: { ownerId: string }) =>
    ownerName(a.ownerId).localeCompare(ownerName(b.ownerId), localeOf(lang));
  // Sıralı çubuk: en çok lead'i olan üstte. Karne ada göre açılır, başlığa basınca sıralanır.
  const distRows = report.rows
    .filter((r) => r.received > 0 || r.open > 0)
    .sort((a, b) => valueOf(b) - valueOf(a) || byName(a, b));
  const distMax = Math.max(1, avg.avg ?? 0, valueOf(report.pool), ...distRows.map(valueOf));
  const distHref = (owner: string | null) =>
    listHref(owner, t(`reports.team.dist.${mode}`), mode === "received" ? periodFilter : { stage: OPEN_STAGES });
  const distNum = (owner: string | null, n: number) => (
    <NumLink href={distHref(owner)} n={n} label={`${ownerName(owner)}, ${t(`reports.team.dist.${mode}`)}`} />
  );
  const devText = (dev: number | null) => {
    if (dev === null || Math.abs(dev) < thresholds.deviation) return null;
    const pct = Math.round(Math.abs(dev) * 100);
    return dev > 0 ? (
      <StatusTag tone="warn" icon="arrowOut">
        {t("reports.team.dist.above", { pct })}
      </StatusTag>
    ) : (
      <StatusTag tone="info" icon="arrowIn">
        {t("reports.team.dist.below", { pct })}
      </StatusTag>
    );
  };

  // ---- Haftalık lead akışı ----
  const flow = report.leadFlow;
  const done = flow.filter((w) => !w.current);
  const sumOf = (list: typeof flow) => list.reduce((s, w) => s + w.count, 0);
  const last4 = sumOf(done.slice(-4));
  const prev4 = sumOf(done.slice(-8, -4));

  const exportCsv = () => {
    const header = [
      t("list.col.owner"),
      t("reports.team.dist.received"),
      t("reports.team.card.col.never"),
      t("reports.team.card.col.overdue"),
      t("reports.team.card.col.open"),
      t("reports.team.card.col.contacts"),
      t("reports.team.card.col.won"),
      `${t("reports.team.card.col.won")} (EUR)`,
    ];
    const raw = (c: TeamCountsDto) =>
      [c.received, c.neverReached, c.overdue, c.open, c.weekContacts, c.won, c.wonEur].map(String);
    const rows = [
      ...scoreRows.map((r) => [ownerName(r.ownerId), ...raw(r)]),
      [t("common.pool"), ...raw(report.pool)],
      [t("reports.summary.totalRow"), ...raw(report.total)],
    ];
    downloadCsv(`ekip-karnesi-${p.today()}.csv`, toCsv(header, rows));
  };

  const scoreCells = (c: TeamCountsDto, owner: string | null | undefined) => {
    // owner undefined = toplam satırı: bağlantı bütün sorumluları açar; eşik kişi başınadır, uyarı etiketi almaz.
    const who = owner === undefined ? t("reports.summary.totalRow") : ownerName(owner);
    const cell = (n: number, label: string, extra: Record<string, string>, limit?: number) => {
      const link = <NumLink href={listHref(owner, label, extra)} n={n} label={`${who}, ${label}`} />;
      return (
        <td className="num">
          {limit !== undefined && owner !== undefined && n >= limit ? (
            <StatusTag tone="warn" icon="warn">
              {link}
            </StatusTag>
          ) : (
            link
          )}
        </td>
      );
    };
    return (
      <>
        {cell(
          c.neverReached,
          t("reports.team.card.col.never"),
          { stage: OPEN_STAGES, contact: "never" },
          thresholds.neverReached,
        )}
        {cell(c.overdue, t("reports.team.card.col.overdue"), { f_next: "overdue" }, thresholds.overdue)}
        {cell(c.open, t("reports.team.card.col.open"), { stage: OPEN_STAGES })}
        <td className="num">{c.weekContacts > 0 ? num(c.weekContacts) : <span className="zero">0</span>}</td>
        <td className="num">
          {c.won > 0 ? `${num(c.won)} · ${eur(c.wonEur, true)}` : <span className="zero">0</span>}
        </td>
      </>
    );
  };

  return frame(
    <>
      <section className="kpis" aria-label={t("reports.kpis")}>
        <div className="kpi">
          <span>{t("reports.team.kpi.received")}</span>
          <b>
            <NumLink
              href={listHref(undefined, t("reports.team.kpi.received"), periodFilter)}
              n={kpis.received}
              label={t("reports.team.kpi.received")}
            />
          </b>
          <small>
            {t("reports.when.period")} ·{" "}
            {t("reports.team.kpi.receivedSub", { n: num(kpis.assigned), pool: num(kpis.received - kpis.assigned) })}
          </small>
        </div>
        <div className="kpi">
          <span>{t("reports.team.kpi.avg")}</span>
          <b>{kpis.receivedPerRep.avg === null ? "—" : num(kpis.receivedPerRep.avg, 1)}</b>
          <small>
            {kpis.receivedPerRep.avg === null
              ? t("reports.team.kpi.avgNone")
              : `${t("reports.when.period")} · ${t("reports.team.kpi.avgSub", {
                  min: num(kpis.receivedPerRep.min ?? 0),
                  max: num(kpis.receivedPerRep.max ?? 0),
                  n: num(kpis.repCount),
                })}`}
          </small>
        </div>
        <div className="kpi">
          <span>{t("reports.team.kpi.pool")}</span>
          <b>
            <NumLink
              href={listHref(null, t("reports.team.kpi.pool"), { stage: OPEN_STAGES })}
              n={kpis.poolOpen}
              label={t("reports.team.kpi.pool")}
            />
          </b>
          <small>
            {t("reports.when.now")} ·{" "}
            {kpis.poolOldestDays === null
              ? t("reports.team.kpi.poolEmpty")
              : kpis.poolOldestDays === 0
                ? t("reports.team.kpi.poolToday")
                : t("reports.team.kpi.poolSub", { n: num(kpis.poolOldestDays) })}
          </small>
        </div>
        <MailKpi trend={trend} failed={trendFailed} num={num} />
      </section>

      <LeadIntake
        intake={report.intake}
        timeZone={ref?.timeZone ?? "Europe/Istanbul"}
        today={p.today()}
        ownerName={ownerName}
        listHref={listHref}
      />

      <section aria-labelledby="tm-card">
        <div className="team-head">
          <h2 id="tm-card">{t("reports.team.card.title")}</h2>
          <button type="button" className="link-btn" onClick={exportCsv}>
            {t("reports.export")}
          </button>
        </div>
        <div className="sr-wrap" tabIndex={0} role="region" aria-labelledby="tm-card">
          <table className="sr-tbl team-tbl">
            <thead>
              <tr className="tm-grp">
                <SortTh id={NAME_SORT} label={t("list.col.owner")} sort={sort} onSort={toggle} rowSpan={2} />
                <th scope="colgroup" colSpan={3}>
                  {t("reports.team.card.grp.now")}
                </th>
                <th scope="colgroup">{t("reports.team.card.grp.week")}</th>
                <th scope="colgroup">{t("reports.team.card.grp.period")}</th>
              </tr>
              <tr className="tm-cols">
                {(["never", "overdue", "open", "contacts", "won"] as const).map((id) => (
                  <SortTh key={id} id={id} label={t(`reports.team.card.col.${id}`)} sort={sort} onSort={toggle} />
                ))}
              </tr>
            </thead>
            <tbody>
              {scoreRows.map((r) => (
                <tr key={r.ownerId}>
                  <th scope="row">{ownerName(r.ownerId)}</th>
                  {scoreCells(r, r.ownerId)}
                </tr>
              ))}
              <tr className="pool">
                <th scope="row">{t("common.pool")}</th>
                {scoreCells(report.pool, null)}
              </tr>
              <tr className="total">
                <th scope="row">{t("reports.summary.totalRow")}</th>
                {scoreCells(report.total, undefined)}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="field-h">
          <Icon name="info" size={14} />{" "}
          {t("reports.team.card.note", { never: thresholds.neverReached, overdue: thresholds.overdue })}
        </p>
      </section>

      <section className="rcard" aria-labelledby="tm-dist">
        <div className="team-head">
          <div className="card-head">
            <h2 id="tm-dist">{t("reports.team.dist.title")}</h2>
            <WhenTag>{t(mode === "received" ? "reports.when.period" : "reports.when.now")}</WhenTag>
          </div>
          <div className="tabs" role="group" aria-label={t("reports.team.dist.mode")}>
            {MODES.map((m) => (
              <button
                key={m}
                type="button"
                className="chip"
                aria-pressed={mode === m}
                onClick={() => patch({ mode: m === "open" ? m : null })}
              >
                {t(`reports.team.dist.${m}`)}
              </button>
            ))}
          </div>
        </div>
        <p>{t(`reports.team.dist.desc.${mode}`)}</p>
        {distRows.length || valueOf(report.pool) > 0 ? (
          <>
            <ul
              className="hbars team-bars"
              style={avg.avg === null ? undefined : { ["--avg" as string]: `${(avg.avg / distMax) * 100}%` }}
            >
              {distRows.map((r) => (
                <li className={"hbar" + (r.counted && avg.avg !== null ? " has-avg" : "")} key={r.ownerId}>
                  <span className="hbar-l">{ownerName(r.ownerId)}</span>
                  <span className="hbar-track" aria-hidden="true">
                    <i style={{ inlineSize: `${(valueOf(r) / distMax) * 100}%` }} />
                  </span>
                  <span className="hbar-v team-v">
                    {distNum(r.ownerId, valueOf(r))}
                    {r.counted ? (
                      devText(mode === "received" ? r.receivedDev : r.openDev)
                    ) : (
                      <small>{t("reports.team.dist.notCounted")}</small>
                    )}
                  </span>
                </li>
              ))}
              <li className="hbar pool">
                <span className="hbar-l">{t("common.pool")}</span>
                <span className="hbar-track info" aria-hidden="true">
                  <i style={{ inlineSize: `${(valueOf(report.pool) / distMax) * 100}%` }} />
                </span>
                <span className="hbar-v team-v">
                  {distNum(null, valueOf(report.pool))}
                  <small>{t("reports.team.dist.notCounted")}</small>
                </span>
              </li>
            </ul>
            {avg.avg !== null && (
              <p className="team-legend">
                <i aria-hidden="true" />
                {t("reports.team.dist.avgLegend", { avg: num(avg.avg, 1), n: num(kpis.repCount) })}
              </p>
            )}
          </>
        ) : (
          <p className="muted">{t("reports.team.dist.empty")}</p>
        )}
        <p className="footnote">{t("reports.team.dist.note")}</p>
      </section>

      <div className="team-pair">
        <section className="rcard" aria-labelledby="tm-mail">
          <div className="card-head">
            <h2 id="tm-mail">{t("reports.team.mail.title")}</h2>
            <WhenTag>{t("reports.when.weeks", { n: trend?.weeks.length ?? 8 })}</WhenTag>
          </div>
          <MailTrend trend={trend} failed={trendFailed} onRetry={mail.reload} num={num} weekLabel={weekLabel} />
        </section>

        <section className="rcard" aria-labelledby="tm-flow">
          <div className="card-head">
            <h2 id="tm-flow">{t("reports.team.flow.title")}</h2>
            <WhenTag>{t("reports.when.weeks", { n: flow.length })}</WhenTag>
          </div>
          <p>{t("reports.team.flow.desc", { n: flow.length })}</p>
          <WeekBars
            weeks={flow.map((w) => ({ week: w.week, start: w.start, current: w.current, value: w.count }))}
            weekLabel={weekLabel}
          />
          <p className="footnote">{t("reports.team.flow.last4", { n: num(last4), prev: num(prev4) })}</p>
        </section>
      </div>
    </>,
  );
}

/** Tamamlanmış son iki haftanın sırası (eğilimde sonuncu, süren haftadır). */
function lastTwoDone(trend: MailTrendDto): { last: number; prev: number } {
  const done = trend.weeks.map((w, i) => (w.current ? -1 : i)).filter((i) => i >= 0);
  return { last: done[done.length - 1] ?? -1, prev: done[done.length - 2] ?? -1 };
}

function MailKpi({ trend, failed, num }: { trend: MailTrendDto | null; failed: boolean; num: (n: number) => string }) {
  const { t } = useLang();
  if (!trend && !failed) return <Skeleton h={96} />;
  const i = trend ? lastTwoDone(trend) : { last: -1, prev: -1 };
  // Hiçbir hesap taranamıyorsa "0" yanıltır: sayı yerine neden gösterilir.
  const blind = !!trend && trend.mailboxes.every((m) => !m.scanOk);
  // Bir kısmı okunamadıysa toplam eksik olabilir; sayının altında söylenir.
  const unread = trend ? trend.mailboxes.filter((m) => !m.scanOk).length : 0;
  return (
    <div className="kpi">
      <span>{t("reports.team.kpi.mail")}</span>
      <b>{trend && !blind && i.last >= 0 ? num(trend.totals[i.last] ?? 0) : "—"}</b>
      <small>
        {blind
          ? t("reports.team.mail.noScan")
          : unread
            ? t("reports.team.kpi.mailPartial", { n: unread })
            : trend && i.prev >= 0
              ? t("reports.team.kpi.mailSub", { n: num(trend.totals[i.prev] ?? 0) })
              : failed
                ? t("reports.team.mail.loadError")
                : ""}
      </small>
    </div>
  );
}

function MailTrend({
  trend,
  failed,
  onRetry,
  num,
  weekLabel,
}: {
  trend: MailTrendDto | null;
  failed: boolean;
  onRetry: () => void;
  num: (n: number) => string;
  weekLabel: (iso: string) => string;
}) {
  const { t } = useLang();
  if (failed && !trend)
    return (
      <p className="muted" role="alert">
        {t("reports.team.mail.loadError")}{" "}
        <Button size="sm" icon="refresh" onClick={onRetry}>
          {t("common.retry")}
        </Button>
      </p>
    );
  if (!trend) return <Skeleton h={240} />;
  const { last, prev } = lastTwoDone(trend);
  const signed = (n: number) => (n > 0 ? `+${num(n)}` : n < 0 ? `−${num(Math.abs(n))}` : "0");
  return (
    <>
      <p>{t("reports.team.mail.desc", { n: trend.weeks.length })}</p>
      <WeekBars weeks={trend.weeks.map((w, i) => ({ ...w, value: trend.totals[i] ?? 0 }))} weekLabel={weekLabel} />
      {last >= 0 && (
        <table className="team-mini">
          <thead>
            <tr>
              <th scope="col">{t("reports.team.mail.col.mailbox")}</th>
              <th scope="col">{t("reports.team.mail.col.lastWeek")}</th>
              <th scope="col">{t("reports.team.mail.col.prevWeek")}</th>
              <th scope="col">{t("reports.team.mail.col.diff")}</th>
            </tr>
          </thead>
          <tbody>
            {trend.mailboxes.map((m) => {
              // Okunamayan hesapta 0, "mail gitmedi" demek değildir: sayı yerine "—".
              const known = (i: number) => {
                const n = i >= 0 ? (m.counts[i] ?? 0) : null;
                return n === 0 && !m.scanOk ? null : n;
              };
              const a = known(last);
              const b = known(prev);
              return (
                <tr key={m.mailbox}>
                  <th scope="row">
                    <bdi>{m.mailbox}</bdi>
                    {!m.scanOk && (
                      <StatusTag tone="warn" icon="warn">
                        {t("reports.team.mail.scanError")}
                      </StatusTag>
                    )}
                  </th>
                  <td>{a === null ? "—" : num(a)}</td>
                  <td>{b === null ? "—" : num(b)}</td>
                  <td>{a === null || b === null ? "—" : signed(a - b)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="team-caution" role="note">
        <Icon name="warn" size={14} /> {t("mail.caution")}
      </p>
    </>
  );
}

/**
 * Haftalık dikey çubuklar (eskiden yeniye). Süren hafta soluk ve çizgilidir, etiketi "sürüyor" yazar. Dar ekranda
 * çubuklar yana kayar; en yeni haftalar görünsün diye kaydırma sona alınır (sağdan sola dillerde de).
 */
function WeekBars({
  weeks,
  weekLabel,
}: {
  weeks: { week: string; start: string; current: boolean; value: number }[];
  weekLabel: (iso: string) => string;
}) {
  const { t } = useLang();
  const count = weeks.length;
  const list = useNewestFirst(count);
  const max = Math.max(1, ...weeks.map((w) => w.value));
  return (
    <ul
      ref={list}
      className="vbars team-vbars"
      style={{ ["--months" as string]: count }}
      role="img"
      aria-label={weeks.map((w) => `${weekLabel(w.start)}: ${w.value}`).join("; ")}
    >
      {weeks.map((w) => (
        <li key={w.week} className={"vbar" + (w.current ? " now" : "")} title={`${w.week}: ${w.value}`}>
          <span className="vbar-v">{w.value || ""}</span>
          <span className="vbar-track">
            <i style={{ blockSize: `${(w.value / max) * 100}%` }} />
          </span>
          <span className="vbar-l">{w.current ? t("reports.team.inProgress") : weekLabel(w.start)}</span>
        </li>
      ))}
    </ul>
  );
}
