import { useEffect, useId, useState } from "react";
import { Button, fmtDate } from "../../components/ui";
import { useLang } from "../../i18n";
import { useCrm } from "../../state/CrmContext";
import { useErrorText, useTeamNames } from "../hooks";
import { endVacation, VacationDialog } from "../VacationDialog";
import { refreshVacations, useVacations } from "../vacation";
import { SectionHead, Write } from "./bits";

/**
 * Bölgeler sekmesinin üstü (2026-12-10): bugün tatilde olanlar. Yönetici bir satışçıyı tatile alır, tatilini
 * düzenler ya da bitirir; tatildekinin yeni lead'i ortak havuza düşer.
 */
export function VacationsCard({ onChanged }: { onChanged: () => void }) {
  const { t } = useLang();
  const { toast } = useCrm();
  const errText = useErrorText();
  const { team, nameOf } = useTeamNames();
  const { away } = useVacations();
  const [pick, setPick] = useState("");
  const [editing, setEditing] = useState<{ userId: string; name: string } | null>(null);
  const [busy, setBusy] = useState("");
  const pickId = useId();

  useEffect(() => void refreshVacations(), []);

  const rows = [...away].sort(([, a], [, b]) => (a ?? "9999").localeCompare(b ?? "9999"));
  const free = team.filter((m) => !away.has(m.id));

  const end = async (userId: string, endsOn: string | null) => {
    setBusy(userId);
    const target = { userId, name: nameOf(userId) };
    const previous = { userId, active: true, endsOn, startedAt: null, setBy: null, openLeadCount: 0 };
    if (await endVacation({ target, previous, toast, t, errText })) onChanged();
    setBusy("");
  };

  return (
    <section className="adm-stack">
      <SectionHead title={t("vacation.admin.title")} help={t("vacation.admin.help")}>
        <Write>
          <span className="adm-inline">
            <label className="sr-only" htmlFor={pickId}>
              {t("vacation.admin.pick")}
            </label>
            <select id={pickId} value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">{t("vacation.admin.pick")}</option>
              {free.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <Button icon="sun" disabled={!pick} onClick={() => setEditing({ userId: pick, name: nameOf(pick) })}>
              {t("vacation.admin.start")}
            </Button>
          </span>
        </Write>
      </SectionHead>
      {rows.length === 0 ? (
        <p className="muted">{t("vacation.admin.empty")}</p>
      ) : (
        <div className="adm-table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th scope="col">{t("vacation.admin.col.who")}</th>
                <th scope="col">{t("vacation.admin.col.until")}</th>
                <th scope="col">
                  <span className="sr-only">{t("people.col.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([userId, endsOn]) => (
                <tr key={userId} aria-busy={busy === userId || undefined}>
                  <th scope="row" className="adm-rowhead">
                    {nameOf(userId)}
                  </th>
                  <td>{endsOn ? fmtDate(endsOn) : t("vacation.untilOff")}</td>
                  <td>
                    <div className="row-actions">
                      <Write>
                        <Button size="sm" variant="ghost" onClick={() => setEditing({ userId, name: nameOf(userId) })}>
                          {t("vacation.change")}
                        </Button>
                        <Button size="sm" loading={busy === userId} onClick={() => void end(userId, endsOn)}>
                          {t("vacation.end")}
                        </Button>
                      </Write>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <VacationDialog
          target={editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setPick("");
            onChanged();
          }}
        />
      )}
    </section>
  );
}
