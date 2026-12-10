import { useEffect, useState } from "react";
import { Button, Icon, fmtDate } from "../components/ui";
import { useLang } from "../i18n";
import { useCrm } from "../state/CrmContext";
import { useErrorText } from "./hooks";
import { endVacation } from "./VacationDialog";
import { refreshVacations, resetVacations, useVacations } from "./vacation";

const REFRESH_MS = 5 * 60_000;

/**
 * Tatil durumu (2026-12-10): açılışta, pencere odağında ve 5 dk'da bir okunur. Tatildeyken başlığın altında kalıcı
 * şerit: ne zamana kadar, yeni lead'lerin havuza düştüğü ve "Tatili bitir". Tatil yoksa hiçbir şey çizmez.
 */
export function VacationStrip({ onEdit }: { onEdit: () => void }) {
  const { t } = useLang();
  const { user, toast } = useCrm();
  const errText = useErrorText();
  const { mine } = useVacations();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    void refreshVacations();
    const id = setInterval(() => void refreshVacations(), REFRESH_MS);
    const focus = () => void refreshVacations();
    window.addEventListener("focus", focus);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", focus);
      resetVacations();
    };
  }, [user]);

  if (!mine?.active) return null;

  const when = mine.endsOn ? t("vacation.until", { date: fmtDate(mine.endsOn) }) : t("vacation.untilOff");
  return (
    <div className="vac-strip" role="status">
      <Icon name="sun" size={18} />
      <span className="vac-strip-text">
        <b>{t("vacation.strip.title", { when })}</b> {t("vacation.strip.body")}
      </span>
      <span className="vac-strip-actions">
        <Button variant="ghost" size="sm" onClick={onEdit} disabled={busy}>
          {t("vacation.change")}
        </Button>
        <Button
          variant="sec"
          size="sm"
          loading={busy}
          onClick={() => {
            setBusy(true);
            void endVacation({ previous: mine, toast, t, errText }).finally(() => setBusy(false));
          }}
        >
          {t("vacation.end")}
        </Button>
      </span>
    </div>
  );
}
