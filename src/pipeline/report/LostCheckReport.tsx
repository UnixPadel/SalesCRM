import { useEffect, useState } from "react";
import { Button, Empty, Icon, Skeleton } from "../../components/ui";
import { localeOf, useLang } from "../../i18n";
import type { LostCheckReportDto, LostCheckRuleDto } from "../../modules/sales-pipeline/api/dto";
import { contactApi } from "../contact/contactApi";
import { useReference, useTeamNames } from "../hooks";
import { downloadCsv, toCsv } from "../list/csv";
import { PeriodFields, usePeriod } from "./period";

const RULES: readonly LostCheckRuleDto[] = [
  "no_contact",
  "price_without_proposal",
  "unqualified_after_qualified",
  "no_response_but_replied",
];

/**
 * Kayıp kontrolü (A4, 2026-12-01; yalnız yönetici): seçilen nedenle lead geçmişi çelişen kayıp kayıtları. Kurallar
 * sunucuda (`domain/lostConsistency.ts`); kayıt engellenmez, burada listelenir.
 */
export function LostCheckReport() {
  const { t, lang } = useLang();
  const { ref, reasonName } = useReference();
  const { team, nameOf } = useTeamNames();
  const p = usePeriod(ref?.timeZone ?? "Europe/Istanbul");
  const [owner, setOwner] = useState("");
  const [report, setReport] = useState<LostCheckReportDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  const key = JSON.stringify({ ...p.range, owner });

  useEffect(() => {
    let alive = true;
    const f = JSON.parse(key) as { from: string | null; to: string | null; owner: string };
    const q = new URLSearchParams();
    if (f.from) q.set("from", f.from);
    if (f.to) q.set("to", f.to);
    if (f.owner) q.set("owner", f.owner);
    contactApi
      .lostCheck(q)
      .then((r) => alive && (setReport(r), setError(null)))
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [key, tick]);

  const dd = (iso: string) =>
    new Date(iso).toLocaleDateString(localeOf(lang), { day: "2-digit", month: "2-digit", year: "numeric" });
  const who = (id: string | null) => (id === null ? "—" : nameOf(id));
  const ruleText = (r: LostCheckRuleDto) => t(`lostCheck.rule.${r}`);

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
      <PeriodFields label={t("reports.lostCheck.period")} p={p} />
      <label className="field">
        <span className="field-l">{t("reports.lostCheck.owner")}</span>
        <select value={owner} onChange={(e) => setOwner(e.target.value)}>
          <option value="">{t("common.all")}</option>
          {team.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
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

  const exportCsv = () => {
    const header = [
      t("reports.lostCheck.col.lead"),
      t("new.company"),
      t("reports.lostCheck.owner"),
      t("reports.lostCheck.col.date"),
      t("reports.lostCheck.col.reason"),
      t("reports.lostCheck.col.note"),
      t("reports.lostCheck.col.rules"),
    ];
    const rows = report.rows.map((r) => [
      r.fullName,
      r.company,
      who(r.userId),
      dd(r.lostAt),
      reasonName(r.reasonCode),
      r.note ?? "",
      r.rules.map(ruleText).join(" · "),
    ]);
    downloadCsv(`kayip-kontrolu-${p.today()}.csv`, toCsv(header, rows));
  };

  return (
    <div className="sr">
      {filtersRow}
      <p className="sr-scope">
        {t("reports.lostCheck.summary", { lost: report.lostTotal, flagged: report.flaggedTotal })}
      </p>
      <p className="field-h">
        <Icon name="info" size={14} /> {t("reports.lostCheck.lede")} {t("reports.lostCheck.legacyNote")}{" "}
        {report.rows.length > 0 && (
          <button type="button" className="link-btn" onClick={exportCsv}>
            {t("reports.export")}
          </button>
        )}
      </p>
      <div className="sr-tiles">
        {RULES.map((r) => (
          <div key={r} className="sr-tile">
            <span className="sr-tl">{ruleText(r)}</span>
            <span className="sr-tv">{report.counts[r].toLocaleString(localeOf(lang))}</span>
          </div>
        ))}
      </div>
      {report.rows.length === 0 ? (
        <Empty title={t("reports.lostCheck.empty")} />
      ) : (
        <section aria-labelledby="lc-1">
          <h2 id="lc-1" className="sr-only">
            {t("reports.tab.lostCheck")}
          </h2>
          <div className="sr-wrap" tabIndex={0} role="region" aria-labelledby="lc-1">
            <table className="sr-tbl lc-tbl">
              <thead>
                <tr>
                  <th scope="col">{t("reports.lostCheck.col.lead")}</th>
                  <th scope="col">{t("reports.lostCheck.owner")}</th>
                  <th scope="col">{t("reports.lostCheck.col.date")}</th>
                  <th scope="col">{t("reports.lostCheck.col.reason")}</th>
                  <th scope="col">{t("reports.lostCheck.col.note")}</th>
                  <th scope="col">{t("reports.lostCheck.col.rules")}</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr key={r.leadId}>
                    <th scope="row" className="no-cap">
                      <a className="drill" href={`#/lead/${encodeURIComponent(r.leadId)}`}>
                        {r.fullName || r.company || "—"}
                      </a>
                      {r.fullName && r.company && <span className="muted"> · {r.company}</span>}
                    </th>
                    <td>{who(r.userId)}</td>
                    <td className="num">{dd(r.lostAt)}</td>
                    <td>{reasonName(r.reasonCode)}</td>
                    <td className="lc-note">{r.note ?? <span className="muted">—</span>}</td>
                    <td>
                      {r.rules.map((x) => (
                        <span key={x} className="lc-rule">
                          <Icon name="warn" size={12} /> {ruleText(x)}
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
