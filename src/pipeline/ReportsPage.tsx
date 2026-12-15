import { useEffect, useMemo, type ReactNode } from "react";
import { Skeleton, eur } from "../components/ui";
import { useDisplayCurrency } from "../state/currency";
import { countryName } from "../domain/constants";
import { localeOf, useLang } from "../i18n";
import { pipelineApi } from "./api";
import { useReference } from "./hooks";
import { SummaryReport } from "./report/SummaryReport";
import { ResponseReport } from "./report/ResponseReport";
import { LostCheckReport } from "./report/LostCheckReport";
import { THIN_LIMIT, Thin, WhenTag, useNewestFirst, useReportFormat } from "./report/format";
import { REPORT_PANEL_ID, ReportTabs, reportTabId, type ReportTab, type TabGroup } from "./report/ReportTabs";
import { ReportParamsCtx, SHARED_KEYS, useReportParams, type ReportParams } from "./report/reportParams";
import { FilterRow, ReportGate, useReportData } from "./report/reportData";
import { TeamReport } from "./report/TeamReport";
import { LogsTab } from "./admin/LogsTab";
import { MailStatsTab } from "./admin/MailStatsTab";
import { CleanupReport } from "./cleanup/CleanupReport";
import { setHashParams } from "../router";
import { useCrm } from "../state/CrmContext";

const MONTH_OPTIONS = [6, 12, 24] as const;
const PERIOD_KEY = "unixcrm.v2.reportMonths";
const loadStage = (q: URLSearchParams) => pipelineApi.reports(Number(q.get("months")));
const rememberedMonths = () => {
  try {
    return localStorage.getItem(PERIOD_KEY);
  } catch {
    return null;
  }
};
const TAB_KEY = "unixcrm.v2.reportTab";

/**
 * Raporlar, iki grup (2026-12-02): **Performans** (Ekip, Özet, Aşama, İlk yanıt, Lead temizliği) ve **Denetim** (Kayıp kontrolü, Loglar,
 * Mail gönderimleri). Ekip ve Kayıp kontrolü yalnız yöneticiye görünür. Loglar ve Mail, Yönetim panelindeki aynı
 * sekmelerdir; sunucunun oturumda verdiği `seesLogs` / `seesMailStats` iznine bakar.
 * Sekme ve süzgeçler adrestedir (`reportParams`); son sekme tarayıcıda hatırlanır.
 */
export function ReportsPage({ params }: { params: URLSearchParams }) {
  const { isAdmin, isViewer, user } = useCrm();
  const manager = isAdmin || isViewer;
  const groups: TabGroup[] = [
    {
      key: "perf" as const,
      tabs: [
        ...(manager ? (["team"] as const) : []),
        "summary" as const,
        "stage" as const,
        "response" as const,
        "cleanup" as const,
      ],
    },
    {
      key: "audit" as const,
      tabs: [
        ...(manager ? (["lostCheck"] as const) : []),
        ...(user?.seesLogs === true ? (["logs"] as const) : []),
        ...(user?.seesMailStats === true ? (["mail"] as const) : []),
      ],
    },
  ].filter((g) => g.tabs.length > 0);
  const tabs = groups.flatMap((g) => g.tabs);
  const remembered = (() => {
    try {
      return localStorage.getItem(TAB_KEY);
    } catch {
      return null;
    }
  })();
  const wanted = params.get("tab") ?? remembered;
  const tab: ReportTab = tabs.find((k) => k === wanted) ?? tabs[0]!;
  // Adres her zaman tam olsun: kopyalanan bağlantı aynı sekmeyi açar.
  const missing = params.get("tab") === null;
  useEffect(() => {
    if (!missing) return;
    const next = new URLSearchParams(params);
    next.set("tab", tab);
    setHashParams("reports", next, true);
  }, [missing, params, tab]);
  const pick = (k: ReportTab) => {
    try {
      localStorage.setItem(TAB_KEY, k);
    } catch {
      /* yalnız kolaylık */
    }
    // Dönem ortaktır, taşınır; diğer süzgeçler sekmeye özeldir.
    const next = new URLSearchParams({ tab: k });
    for (const key of SHARED_KEYS) {
      const v = params.get(key);
      if (v) next.set(key, v);
    }
    setHashParams("reports", next, true);
  };
  const ctx = useMemo<ReportParams>(() => {
    const full = new URLSearchParams(params);
    full.set("tab", tab);
    return {
      params: full,
      query: full.toString(),
      patch: (changes) => {
        const next = new URLSearchParams(full);
        for (const [k, v] of Object.entries(changes)) {
          if (v) next.set(k, v);
          else next.delete(k);
        }
        setHashParams("reports", next, true);
      },
    };
  }, [params, tab]);
  const { t } = useLang();
  return (
    <section className="pl-page reports-page">
      <ReportTabs groups={groups} tab={tab} onPick={pick} />
      <ReportParamsCtx.Provider value={ctx}>
        <div className="reports-panel" role="tabpanel" id={REPORT_PANEL_ID} aria-labelledby={reportTabId(tab)}>
          {tab === "stage" ? (
            <StageReport />
          ) : tab === "logs" ? (
            // Başlığı kendi bölüm başlığında (SectionHead, h1); ikinci kez yazılmaz.
            <LogsTab level={1} />
          ) : tab === "mail" ? (
            <MailStatsTab level={1} />
          ) : (
            <>
              <h1 className="pl-title">{t(`reports.tab.${tab}`)}</h1>
              {tab === "team" ? (
                <TeamReport />
              ) : tab === "summary" ? (
                <SummaryReport />
              ) : tab === "response" ? (
                <ResponseReport />
              ) : tab === "cleanup" ? (
                <CleanupReport />
              ) : (
                <LostCheckReport />
              )}
            </>
          )}
        </div>
      </ReportParamsCtx.Provider>
    </section>
  );
}

/**
 * Raporlar (Faz 6c): yeni aşama olaylarından, sunucuda hesaplanır (`GET /reports`). Dört KPI ve beş grafik:
 * aylık kazanılan, aşamaya göre dönüşüm, ülkeye göre açık hat, kayıp nedenleri, kaynağa göre lead. Boş veride de
 * çalışır: aylar sıfır çubuklarla çizilir, oranlar "—". Dönem (6 / 12 / 24 ay) tarayıcıda hatırlanır.
 */
function StageReport() {
  const { t, lang } = useLang();
  // Tutarlar hesap menüsündeki görünüm para biriminde; değişince yeniden çizilir.
  useDisplayCurrency();
  const { stageName, reasonName } = useReference();
  const { pct } = useReportFormat();
  const { params, patch } = useReportParams();
  const months =
    [params.get("months"), rememberedMonths()]
      .map(Number)
      .find((n) => (MONTH_OPTIONS as readonly number[]).includes(n)) ?? 12;
  const data = useReportData(`months=${months}`, loadStage);
  const { report } = data;
  const monthList = useNewestFirst(report?.months.length ?? 0);
  const pickMonths = (n: number) => {
    patch({ months: String(n) });
    try {
      localStorage.setItem(PERIOD_KEY, String(n));
    } catch {
      /* depolama kapalı */
    }
  };

  const head = (
    <div className="reports-head">
      <h1 id="reports-h" className="pl-title">
        {t("reports.tab.stage")}
      </h1>
      <FilterRow loading={data.loading}>
        <div className="tabs" role="group" aria-label={t("reports.periodLabel")}>
          {MONTH_OPTIONS.map((n) => (
            <button key={n} type="button" className="chip" aria-pressed={months === n} onClick={() => pickMonths(n)}>
              {t("reports.period", { n })}
            </button>
          ))}
        </div>
      </FilterRow>
    </div>
  );
  const skeleton = (
    <>
      <div className="kpis">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} h={96} />
        ))}
      </div>
      <Skeleton h={300} />
    </>
  );
  const frame = (body: ReactNode) => (
    <div className="reports" aria-labelledby="reports-h">
      {head}
      <ReportGate data={data} skeleton={skeleton}>
        {body}
      </ReportGate>
    </div>
  );
  if (!report) return frame(null);

  const monthLabel = (ym: string) => {
    const [y, m] = ym.split("-").map(Number) as [number, number];
    return new Date(y, m - 1, 1).toLocaleDateString(localeOf(lang), {
      month: "short",
      year: "2-digit",
    });
  };
  const { kpis } = report;
  const maxMonth = Math.max(1, ...report.wonByMonth.map((m) => m.totalEur));
  // Çubuk yalnız avro tutarıdır; lead sayısı yazıda durur (ikisi aynı ölçekte karışmasın).
  const maxCountry = Math.max(1, ...report.openByCountry.map((c) => c.totalEur));
  const lostTotal = report.lostReasons.reduce((s, r) => s + r.count, 0);
  const maxSource = Math.max(1, ...report.leadsBySource.map((s) => s.count));
  const wonMonths = report.wonByMonth.filter((m) => m.count > 0);
  const periodLabel = t("reports.period", { n: months });

  return frame(
    <>
      <section className="kpis" aria-label={t("reports.kpis")}>
        <Kpi
          label={t("reports.kpi.open")}
          value={eur(kpis.openTotalEur)}
          sub={`${t("reports.when.now")} · ${t("reports.kpi.openSub", { n: kpis.openCount })}`}
        />
        <Kpi
          label={t("reports.kpi.wonThisMonth")}
          value={eur(kpis.wonThisMonth.totalEur)}
          sub={t("reports.kpi.wonThisMonthSub", { n: kpis.wonThisMonth.count })}
        />
        <Kpi
          label={t("reports.kpi.winRate")}
          value={pct(kpis.winRate)}
          thin={kpis.winRate !== null && kpis.closedWon + kpis.closedLost < THIN_LIMIT}
          sub={`${t("reports.when.all")} · ${t("reports.kpi.winRateSub", { won: kpis.closedWon, lost: kpis.closedLost })}`}
        />
        <Kpi
          label={t("reports.kpi.leads")}
          value={String(report.leadsBySource.reduce((s, r) => s + r.count, 0))}
          sub={periodLabel}
        />
      </section>

      <div className="rgrid">
        <section className="rcard wide" aria-labelledby="r-month">
          <CardHead id="r-month" title={t("reports.won.title")} when={periodLabel} />
          <p>{t("reports.won.desc", { n: months })}</p>
          <ul
            ref={monthList}
            className="vbars"
            style={{ ["--months" as string]: report.months.length }}
            role="img"
            aria-label={
              wonMonths.length
                ? wonMonths.map((m) => `${monthLabel(m.month)}: ${m.count} · ${eur(m.totalEur)}`).join("; ")
                : t("reports.won.empty")
            }
          >
            {report.wonByMonth.map((m) => (
              <li key={m.month} className="vbar" title={`${monthLabel(m.month)}: ${m.count} · ${eur(m.totalEur)}`}>
                <span className="vbar-v">{m.count ? `${eur(m.totalEur, true)} · ${m.count}` : ""}</span>
                <span className="vbar-track">
                  <i style={{ blockSize: `${(m.totalEur / maxMonth) * 100}%` }} />
                </span>
                <span className="vbar-l">{monthLabel(m.month)}</span>
              </li>
            ))}
          </ul>
          {!wonMonths.length && <p className="muted">{t("reports.won.empty")}</p>}
        </section>

        <section className="rcard" aria-labelledby="r-rate">
          <CardHead id="r-rate" title={t("reports.conv.title")} when={t("reports.when.all")} />
          <p>{t("reports.conv.desc")}</p>
          <ul className="hbars">
            {report.conversionByStage.map((r, i) => (
              <li className="hbar" key={r.stage}>
                <span className="hbar-l">
                  {i + 1}. {stageName(r.stage)}
                </span>
                <span className="hbar-track" aria-hidden="true">
                  <i style={{ inlineSize: `${(r.rate ?? 0) * 100}%` }} />
                </span>
                <span className="hbar-v">
                  {pct(r.rate)}
                  {r.rate !== null && r.closed < THIN_LIMIT && <Thin />}
                  <small>{t("reports.conv.sub", { won: r.won, closed: r.closed, reached: r.reached })}</small>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="rcard" aria-labelledby="r-country">
          <CardHead id="r-country" title={t("reports.country.title")} when={t("reports.when.now")} />
          <p>{t("reports.country.desc")}</p>
          {report.openByCountry.length ? (
            <ul className="hbars">
              {report.openByCountry.map((c) => (
                <li className="hbar" key={c.country || "-"}>
                  <span className="hbar-l">{c.country ? countryName(c.country) : t("common.unknown")}</span>
                  <span className="hbar-track info" aria-hidden="true">
                    <i style={{ inlineSize: `${(c.totalEur / maxCountry) * 100}%` }} />
                  </span>
                  <span className="hbar-v">
                    {eur(c.totalEur, true)}
                    <small>{t("reports.country.sub", { n: c.count })}</small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t("reports.country.empty")}</p>
          )}
        </section>

        <section className="rcard" aria-labelledby="r-lost">
          <CardHead id="r-lost" title={t("reports.lost.title")} when={t("reports.when.all")} />
          <p>{t("reports.lost.desc", { n: lostTotal })}</p>
          {report.lostReasons.length ? (
            <ul className="hbars">
              {report.lostReasons.map((r) => (
                <li className="hbar" key={r.code}>
                  <span className="hbar-l" title={reasonName(r.code)}>
                    {r.code === "unspecified" ? t("reports.lost.unspecified") : reasonName(r.code)}
                  </span>
                  <span className="hbar-track bad" aria-hidden="true">
                    <i style={{ inlineSize: `${(r.count / Math.max(1, lostTotal)) * 100}%` }} />
                  </span>
                  <span className="hbar-v">{t("reports.lost.sub", { n: r.count })}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t("reports.lost.empty")}</p>
          )}
        </section>

        <section className="rcard wide" aria-labelledby="r-source">
          <CardHead id="r-source" title={t("reports.source.title")} when={periodLabel} />
          <p>{t("reports.source.desc", { n: months })}</p>
          {report.leadsBySource.length ? (
            <ul className="hbars">
              {report.leadsBySource.map((s) => (
                <li className="hbar" key={s.source}>
                  <span className="hbar-l">{t(`source.${s.source}`)}</span>
                  <span className="hbar-track" aria-hidden="true">
                    <i style={{ inlineSize: `${(s.count / maxSource) * 100}%` }} />
                  </span>
                  <span className="hbar-v">
                    {s.count}
                    <small>
                      {t("reports.source.sub", { won: s.won, pct: s.count ? Math.round((s.won / s.count) * 100) : 0 })}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t("reports.source.empty")}</p>
          )}
        </section>
      </div>
      <p className="footnote">{t("reports.footnote")}</p>
    </>,
  );
}

/** Kart başlığı ve hangi zamana baktığı ("Şu an", "Tüm zamanlar", "Son 12 ay"). */
function CardHead({ id, title, when }: { id: string; title: string; when: string }) {
  return (
    <div className="card-head">
      <h2 id={id}>{title}</h2>
      <WhenTag>{when}</WhenTag>
    </div>
  );
}

function Kpi({ label, value, sub, thin }: { label: string; value: string; sub: string; thin?: boolean }) {
  return (
    <div className="kpi">
      <span>{label}</span>
      <b>{value}</b>
      <small>{sub}</small>
      {thin && <Thin />}
    </div>
  );
}
