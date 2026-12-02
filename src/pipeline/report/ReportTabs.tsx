import { useEffect, useRef, type KeyboardEvent } from "react";
import { useLang } from "../../i18n";

export type ReportTab = "team" | "summary" | "stage" | "response" | "lostCheck" | "logs" | "mail";
export interface TabGroup {
  key: "perf" | "audit";
  tabs: ReportTab[];
}

export const REPORT_PANEL_ID = "report-panel";
export const reportTabId = (k: ReportTab) => `report-tab-${k}`;

/**
 * Rapor sekmeleri iki grupta: Performans ve Denetim. Her grup kendi sekme listesidir; ok tuşları, Home ve End grup
 * içinde gezer. Telefonda yana kayar; açık sekme görünür yere kaydırılır.
 */
export function ReportTabs({
  groups,
  tab,
  onPick,
}: {
  groups: TabGroup[];
  tab: ReportTab;
  onPick: (k: ReportTab) => void;
}) {
  const { t } = useLang();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = root.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    on?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [tab]);

  const onKey = (e: KeyboardEvent<HTMLButtonElement>, list: ReportTab[], i: number) => {
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const last = list.length - 1;
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? last
          : e.key === (rtl ? "ArrowLeft" : "ArrowRight")
            ? i === last
              ? 0
              : i + 1
            : e.key === (rtl ? "ArrowRight" : "ArrowLeft")
              ? i === 0
                ? last
                : i - 1
              : null;
    if (next === null) return;
    e.preventDefault();
    const k = list[next]!;
    onPick(k);
    document.getElementById(reportTabId(k))?.focus();
  };

  return (
    <div className="report-tabs" ref={root}>
      {groups.map((g) => (
        <div className="rt-group" key={g.key}>
          {groups.length > 1 && (
            <span className="rt-cap" id={`report-group-${g.key}`}>
              {t(`reports.group.${g.key}`)}
            </span>
          )}
          <div
            className="tabs"
            role="tablist"
            {...(groups.length > 1
              ? { "aria-labelledby": `report-group-${g.key}` }
              : { "aria-label": t("reports.title") })}
          >
            {g.tabs.map((k, i) => (
              <button
                key={k}
                id={reportTabId(k)}
                type="button"
                role="tab"
                aria-selected={tab === k}
                aria-controls={REPORT_PANEL_ID}
                // Açık sekme bu grupta değilse gruba ilk sekmesinden girilir.
                tabIndex={tab === k || (!g.tabs.includes(tab) && i === 0) ? 0 : -1}
                className={"tab" + (tab === k ? " on" : "")}
                onClick={() => onPick(k)}
                onKeyDown={(e) => onKey(e, g.tabs, i)}
              >
                {t(`reports.tab.${k}`)}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
