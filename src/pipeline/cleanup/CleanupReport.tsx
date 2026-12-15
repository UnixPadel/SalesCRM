import { useEffect, useMemo, useState } from "react";
import { Button, Empty, Icon, Skeleton, StatusTag } from "../../components/ui";
import { useLang } from "../../i18n";
import type { CleanupSegmentDto, LeadListDto } from "../../modules/sales-pipeline/api/dto";
import { useCrm } from "../../state/CrmContext";
import { pipelineApi } from "../api";
import { useErrorText, useReference, useTeamNames } from "../hooks";
import { CLEANUP_WORKDAYS, cleanupStats } from "./cleanupStats";
import { CLEANUP_PARAM, SEGMENT_ICON, SEGMENT_ORDER, SEGMENT_TONE, ZERO_TARGET } from "./cleanupView";

/**
 * Lead temizliği ilerleme ekranı (Raporlar → "Lead temizliği", 2026-12-15). Açık lead'leri gruplara göre sayar,
 * sorumlu bazında gösterir; her sayı Lead listesinde o lead'leri açar. Satışçı kendi lead'lerini ve havuzu görür
 * (liste görünürlüğü). Grup kuralı sunucudadır; burada yalnız sayım.
 */
export function CleanupReport() {
  const { t } = useLang();
  const { isAdmin } = useCrm();
  const { ref } = useReference();
  const { nameOf } = useTeamNames();
  const errText = useErrorText();
  const [rows, setRows] = useState<LeadListDto[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    setError(null);
    pipelineApi
      .list({ limit: 2000 })
      .then((r) => live && setRows(r))
      .catch((e: unknown) => live && setError(e));
    return () => {
      live = false;
    };
  }, [reload]);

  const tz = ref?.timeZone ?? "Europe/Istanbul";
  const stats = useMemo(() => {
    if (!rows) return null;
    const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return cleanupStats(rows, (iso) => fmt.format(new Date(iso)), fmt.format(new Date()));
  }, [rows, tz]);

  const href = (seg: CleanupSegmentDto | null, owner?: string | null) => {
    const p = new URLSearchParams();
    p.set("from", "report");
    p.set("fromLabel", seg ? t(`cleanup.seg.${seg}`) : t("cleanup.title"));
    if (seg) p.set(CLEANUP_PARAM, seg);
    if (owner !== undefined) p.set("owner", owner ?? "pool");
    p.set("sort", seg === "new" ? "createdAt" : "cleanup");
    return `#/list?${p.toString()}`;
  };
  const num = (n: number, seg: CleanupSegmentDto | null, owner?: string | null) =>
    n === 0 ? (
      <span className="zero">0</span>
    ) : (
      <a className="drill" href={href(seg, owner)}>
        {n}
      </a>
    );

  if (error) {
    return (
      <div className="sr">
        <p className="field-err" role="alert">
          {t("cleanup.loadError")} {errText(error)}
        </p>
        <Button onClick={() => setReload((x) => x + 1)}>{t("common.retry")}</Button>
      </div>
    );
  }
  if (!stats) {
    return (
      <div className="sr" aria-busy="true" aria-label={t("common.loading")}>
        <div className="sr-tiles">
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} h={96} />
          ))}
        </div>
        <Skeleton h={240} />
      </div>
    );
  }

  const owners = [...stats.byOwner]
    .filter((r) => r.open > 0 || r.today > 0)
    .sort((x, y) =>
      x.ownerId === null ? 1 : y.ownerId === null ? -1 : nameOf(x.ownerId).localeCompare(nameOf(y.ownerId), "tr"),
    );

  return (
    <div className="sr cleanup">
      <p className="sr-scope">
        {isAdmin ? t("cleanup.intro") : t("cleanup.introRep")} {t("reports.summary.hint")}
      </p>

      {stats.open === 0 ? (
        <Empty title={t("cleanup.empty")} />
      ) : (
        <>
          <section aria-labelledby="cl-goal">
            <h2 id="cl-goal">{t("cleanup.goals")}</h2>
            <div className="sr-tiles">
              <div className={"sr-tile" + (stats.totals.new > 0 ? " cl-due" : " cl-done")}>
                <span className="sr-tl">{t("cleanup.seg.new")}</span>
                <span className="sr-tv">{num(stats.totals.new, "new")}</span>
                <span className="sr-ts">{t("cleanup.target0")}</span>
              </div>
              <div className={"sr-tile" + (stats.withoutNextStep > 0 ? " cl-due" : " cl-done")}>
                <span className="sr-tl">{t("cleanup.withoutNext")}</span>
                <span className="sr-tv">
                  {stats.withoutNextStep === 0 ? (
                    <span className="zero">0</span>
                  ) : (
                    <a
                      className="drill"
                      href={`#/list?from=report&fromLabel=${encodeURIComponent(t("cleanup.withoutNext"))}&rotting=1`}
                    >
                      {stats.withoutNextStep}
                    </a>
                  )}
                </span>
                <span className="sr-ts">{t("cleanup.target0")}</span>
              </div>
              <div className="sr-tile">
                <span className="sr-tl">{t("cleanup.closeReady")}</span>
                <span className="sr-tv">{stats.closeSuggested}</span>
                <span className="sr-ts">{t("cleanup.closeReadyHint")}</span>
              </div>
              <div className="sr-tile">
                <span className="sr-tl">{t("cleanup.todayDone")}</span>
                <span className="sr-tv">{stats.today}</span>
                <span className="sr-ts">{t("cleanup.openTotal", { n: stats.open })}</span>
              </div>
            </div>
          </section>

          <section aria-labelledby="cl-seg">
            <h2 id="cl-seg">{t("cleanup.groups")}</h2>
            <ol className="cl-groups">
              {SEGMENT_ORDER.map((seg) => (
                <li key={seg} className="cl-group">
                  <StatusTag tone={SEGMENT_TONE[seg]} icon={SEGMENT_ICON[seg]}>
                    {t(`cleanup.seg.${seg}`)}
                  </StatusTag>
                  <span className="cl-n">{num(stats.totals[seg], seg)}</span>
                  <span className="cl-do">{t(`cleanup.do.${seg}`)}</span>
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="cl-own">
            <h2 id="cl-own">{t("cleanup.byOwner")}</h2>
            <p className="sr-scope">{t("cleanup.dailyHint", { days: CLEANUP_WORKDAYS })}</p>
            <div className="sr-wrap">
              <table className="sr-tbl">
                <thead>
                  <tr>
                    <th scope="col">{t("list.col.owner")}</th>
                    {SEGMENT_ORDER.map((seg) => (
                      <th key={seg} scope="col">
                        {t(`cleanup.seg.${seg}`)}
                      </th>
                    ))}
                    <th scope="col">{t("cleanup.col.open")}</th>
                    <th scope="col">{t("cleanup.col.daily")}</th>
                    <th scope="col">{t("cleanup.col.today")}</th>
                  </tr>
                </thead>
                <tbody>
                  {owners.map((r) => (
                    <tr key={r.ownerId ?? "pool"}>
                      <th scope="row">{nameOf(r.ownerId)}</th>
                      {SEGMENT_ORDER.map((seg) => (
                        <td key={seg} className="num">
                          {num(r.counts[seg], seg, r.ownerId)}
                        </td>
                      ))}
                      <td className="num strong">{num(r.open, null, r.ownerId)}</td>
                      <td className="num">{r.dailyTarget > 0 ? `~${r.dailyTarget}` : "—"}</td>
                      <td className="num">
                        {r.today >= r.dailyTarget && r.dailyTarget > 0 ? (
                          <span className="cl-met">
                            <Icon name="check" size={14} /> {r.today}
                          </span>
                        ) : (
                          r.today
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="total">
                    <th scope="row">{t("cleanup.col.total")}</th>
                    {SEGMENT_ORDER.map((seg) => (
                      <td key={seg} className="num">
                        {num(stats.totals[seg], seg)}
                      </td>
                    ))}
                    <td className="num">{stats.open}</td>
                    <td className="num">—</td>
                    <td className="num">{stats.today}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            {ZERO_TARGET.some((s) => stats.totals[s] > 0) && <p className="sr-ts">{t("cleanup.rule")}</p>}
          </section>
        </>
      )}
    </div>
  );
}
