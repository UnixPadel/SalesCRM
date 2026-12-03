import { type ReactNode } from "react";
import { Icon } from "../../components/ui";
import { localeOf, useLang } from "../../i18n";
import type { IntakeCountsDto, IntakeOwnerRowDto, TeamIntakeDto } from "../../modules/sales-pipeline/api/dto";
import { downloadCsv, toCsv } from "../list/csv";
import { WhenTag, useReportFormat } from "./format";
import { NAME_SORT, NumLink, SortTh, useOwnerSort } from "./tableTools";

const WINDOWS = [
  { id: "h24", days: 1 },
  { id: "d7", days: 7 },
  { id: "d30", days: 30 },
] as const;
type WindowId = (typeof WINDOWS)[number]["id"];

/**
 * Gelen lead (2026-12-03): iki ayrı tablo. Birincisi şirketin toplamı (satırlar süre), ikincisi satışçılar (satırlar
 * kişi). Süreler sabittir, üstteki dönem süzgecine bakmaz. Sayıya basınca aynı lead'ler listede açılır.
 */
export function LeadIntake({
  intake,
  timeZone,
  today,
  ownerName,
  listHref,
}: {
  intake: TeamIntakeDto;
  timeZone: string;
  today: string;
  ownerName: (id: string | null) => string;
  listHref: (owner: string | null | undefined, label: string, extra: Record<string, string>) => string;
}) {
  const { t, lang } = useLang();
  const { num } = useReportFormat();
  const { sorted, sort, toggle } = useOwnerSort<IntakeOwnerRowDto>(
    intake.rows,
    ownerName,
    { perDay: (r) => r.perDay, h24: (r) => r.h24, d7: (r) => r.d7, d30: (r) => r.d30 },
    "inSort",
  );
  const { pool, total } = intake;
  if (total.d30 === 0)
    return (
      <section className="rcard" aria-labelledby="tm-intake">
        <IntakeHead id="tm-intake" icon="inbox" title={t("reports.team.intake.total.title")} />
        <p className="muted">{t("reports.team.intake.empty")}</p>
      </section>
    );

  /** Küçük ortalama "0" görünmesin: gelen lead varsa "<0,1". */
  const perDay = (n: number) => (n > 0 && n < 0.1 ? `<${num(0.1, 1)}` : num(n, 1));
  const at = new Date(intake.windows.h24.to).toLocaleTimeString(localeOf(lang), {
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  });
  const windowName = (w: WindowId) => t(`reports.team.intake.${w}`);
  /** owner undefined = bütün sorumlular, null = havuz. */
  const cell = (n: number, w: WindowId, owner: string | null | undefined) => {
    const who = owner === undefined ? t("reports.summary.totalRow") : ownerName(owner);
    const { from, to } = intake.windows[w];
    const href = listHref(owner, windowName(w), { f_created: `${from}..${to}` });
    return (
      <td className="num" key={w}>
        <NumLink href={href} n={n} label={`${who}, ${windowName(w)}`} />
      </td>
    );
  };
  const ownerCells = (c: IntakeCountsDto, owner: string | null | undefined) => (
    <>
      <td className="num avg">{perDay(c.perDay)}</td>
      {WINDOWS.map((w) => cell(c[w.id], w.id, owner))}
    </>
  );

  const exportCsv = () => {
    const header = [
      t("list.col.owner"),
      `${t("reports.team.intake.perDay")} (${t("reports.team.intake.d30")})`,
      ...WINDOWS.map((w) => windowName(w.id)),
    ];
    const raw = (c: IntakeCountsDto) => [num(c.perDay, 2), ...WINDOWS.map((w) => String(c[w.id]))];
    const rows = [
      ...sorted.map((r) => [ownerName(r.ownerId), ...raw(r)]),
      [t("common.pool"), ...raw(pool)],
      [t("reports.summary.totalRow"), ...raw(total)],
    ];
    downloadCsv(`gelen-lead-${today}.csv`, toCsv(header, rows));
  };

  return (
    <>
      <section className="rcard" aria-labelledby="tm-intake">
        <IntakeHead id="tm-intake" icon="inbox" title={t("reports.team.intake.total.title")} />
        <p>{t("reports.team.intake.total.desc", { time: at })}</p>
        <div className="sr-wrap" tabIndex={0} role="region" aria-labelledby="tm-intake">
          <table className="sr-tbl intake-tbl">
            <thead>
              <tr>
                <th scope="col">{t("reports.team.intake.col.window")}</th>
                <th scope="col">{t("reports.team.intake.col.received")}</th>
                <th scope="col">{t("reports.team.intake.col.assigned")}</th>
                <th scope="col">{t("reports.team.intake.col.pool")}</th>
                <th scope="col" className="avg">
                  {t("reports.team.intake.perDay")}
                </th>
              </tr>
            </thead>
            <tbody>
              {WINDOWS.map(({ id, days }) => (
                <tr key={id}>
                  <th scope="row">{windowName(id)}</th>
                  {cell(total[id], id, undefined)}
                  {/* Liste "bütün satışçılar, havuz hariç" diye süzemez: düz sayı. */}
                  <td className="num">{num(total[id] - pool[id])}</td>
                  <td className="num">
                    <NumLink
                      href={listHref(null, windowName(id), {
                        f_created: `${intake.windows[id].from}..${intake.windows[id].to}`,
                      })}
                      n={pool[id]}
                      label={`${ownerName(null)}, ${windowName(id)}`}
                    />
                  </td>
                  <td className="num avg">{perDay(total[id] / days)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rcard" aria-labelledby="tm-intake-rep">
        <IntakeHead id="tm-intake-rep" icon="users" title={t("reports.team.intake.rep.title")}>
          <button type="button" className="link-btn" onClick={exportCsv}>
            {t("reports.export")}
          </button>
        </IntakeHead>
        <p>{t("reports.team.intake.rep.desc")}</p>
        <div className="sr-wrap" tabIndex={0} role="region" aria-labelledby="tm-intake-rep">
          <table className="sr-tbl intake-tbl">
            <thead>
              <tr>
                <SortTh id={NAME_SORT} label={t("list.col.owner")} sort={sort} onSort={toggle} />
                <SortTh
                  id="perDay"
                  className="avg"
                  label={t("reports.team.intake.perDay")}
                  sub={t("reports.team.intake.d30")}
                  sort={sort}
                  onSort={toggle}
                />
                {WINDOWS.map((w) => (
                  <SortTh key={w.id} id={w.id} label={windowName(w.id)} sort={sort} onSort={toggle} />
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.ownerId}>
                  <th scope="row">{ownerName(r.ownerId)}</th>
                  {ownerCells(r, r.ownerId)}
                </tr>
              ))}
              <tr className="pool">
                <th scope="row">{t("common.pool")}</th>
                {ownerCells(pool, null)}
              </tr>
              <tr className="total">
                <th scope="row">{t("reports.summary.totalRow")}</th>
                {ownerCells(total, undefined)}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="footnote">{t("reports.team.intake.note")}</p>
      </section>
    </>
  );
}

function IntakeHead({ id, icon, title, children }: { id: string; icon: string; title: string; children?: ReactNode }) {
  const { t } = useLang();
  return (
    <div className="team-head">
      <div className="card-head">
        <Icon name={icon} size={20} className="intake-ic" />
        <h2 id={id}>{title}</h2>
        <WhenTag>{t("reports.team.intake.fixed")}</WhenTag>
      </div>
      {children}
    </div>
  );
}
