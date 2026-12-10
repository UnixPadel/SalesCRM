import { useEffect, useId, useState } from "react";
import { Button, Field, Icon, Modal, fmtDate } from "../components/ui";
import { useLang } from "../i18n";
import type { VacationStatusDto } from "../modules/sales-pipeline/api/dto";
import { useCrm } from "../state/CrmContext";
import { useErrorText } from "./hooks";
import { applyMine, plusDays, refreshVacations, teamToday, useVacations, vacationApi } from "./vacation";

/** Tatil en çok bu kadar gün ileriye (sunucu da denetler). */
const MAX_DAYS = 365;
const DEFAULT_DAYS = 7;

/**
 * "Tatile çık" penceresi (2026-12-10). Kişi kendi tatilini açar ya da düzenler; yönetici `target` ile başkasınınkini.
 * Ne zamana kadar: belirli bir gün (dahil) ya da "ben kapatana kadar". İstenirse açık lead'ler ortak havuza bırakılır.
 */
export function VacationDialog({
  target,
  onClose,
  onDone,
}: {
  /** Yönetici başkası için açtıysa o kişi; verilmezse oturumdaki kişi. */
  target?: { userId: string; name: string } | undefined;
  onClose: () => void;
  /** Kaydedildi ya da bitti; havuza bırakılan lead sayısıyla (açık sayfa yenilensin diye). */
  onDone?: ((released: number) => void) | undefined;
}) {
  const { t } = useLang();
  const { toast } = useCrm();
  const errText = useErrorText();
  const { mine } = useVacations();
  const self = !target;
  const today = teamToday();
  const [status, setStatus] = useState<VacationStatusDto | null>(self ? mine : null);
  const [mode, setMode] = useState<"date" | "open">("date");
  const [endsOn, setEndsOn] = useState(plusDays(today, DEFAULT_DAYS));
  const [release, setRelease] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "end">("");
  const dateErrId = useId();

  useEffect(() => {
    let live = true;
    (target ? vacationApi.statusFor(target.userId) : vacationApi.me())
      .then((s) => {
        if (!live) return;
        setStatus(s);
        if (s.active) {
          setMode(s.endsOn ? "date" : "open");
          if (s.endsOn) setEndsOn(s.endsOn);
        }
      })
      .catch((e: unknown) => live && toast(errText(e), { bad: true }));
    return () => {
      live = false;
    };
  }, [target, toast, errText]);

  const active = status?.active === true;
  const openLeads = status?.openLeadCount ?? 0;
  const max = plusDays(today, MAX_DAYS);
  const title = target
    ? t(active ? "vacation.editFor" : "vacation.startFor", { name: target.name })
    : t(active ? "vacation.edit" : "vacation.start");

  const validate = (): string => {
    if (mode === "open") return "";
    if (!endsOn) return t("vacation.err.dateRequired");
    if (endsOn < today) return t("err.vacation.date_past");
    if (endsOn > max) return t("err.vacation.date_too_far");
    return "";
  };

  const save = async () => {
    const problem = validate();
    setError(problem);
    if (problem) return;
    setBusy("save");
    try {
      const body = { endsOn: mode === "open" ? null : endsOn, releaseOpenLeads: release };
      const next = target ? await vacationApi.startFor(target.userId, body) : await vacationApi.start(body);
      if (self) applyMine(next);
      else void refreshVacations();
      const when = next.endsOn ? t("vacation.until", { date: fmtDate(next.endsOn) }) : t("vacation.untilOff");
      const msg = target
        ? t("vacation.savedFor", { name: target.name, when })
        : t(active ? "vacation.updated" : "vacation.started", { when });
      toast(next.released ? `${msg} ${t("vacation.releasedN", { n: next.released })}` : msg);
      onDone?.(next.released ?? 0);
      onClose();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy("");
    }
  };

  const end = async () => {
    setBusy("end");
    try {
      await endVacation({ target, previous: status, toast, t, errText });
      onDone?.(0);
      onClose();
    } finally {
      setBusy("");
    }
  };

  return (
    <Modal
      title={title}
      onClose={onClose}
      width={480}
      footer={
        <>
          {active && (
            <Button
              variant="ghost"
              className="vac-end"
              loading={busy === "end"}
              disabled={!!busy}
              onClick={() => void end()}
            >
              {t("vacation.end")}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose} disabled={!!busy}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="pri"
            icon="sun"
            loading={busy === "save"}
            disabled={!!busy || !status}
            onClick={() => void save()}
          >
            {t(active ? "common.save" : "vacation.startBtn")}
          </Button>
        </>
      }
    >
      <form
        className="vac-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <p className="vac-info">
          <Icon name="users" size={16} />
          <span>{t(target ? "vacation.infoFor" : "vacation.info", { name: target?.name ?? "" })}</span>
        </p>
        <fieldset className="vac-pick">
          <legend>{t("vacation.until.legend")}</legend>
          <label className="vac-opt">
            <input type="radio" name="vac-mode" checked={mode === "date"} onChange={() => setMode("date")} />
            {t("vacation.mode.date")}
          </label>
          <div className="vac-date">
            <Field
              label={t("vacation.lastDay")}
              hint={t("vacation.lastDay.hint")}
              error={error && mode === "date" ? error : undefined}
              errorId={dateErrId}
            >
              <input
                type="date"
                value={endsOn}
                min={today}
                max={max}
                required={mode === "date"}
                disabled={mode !== "date"}
                aria-describedby={error && mode === "date" ? dateErrId : undefined}
                onChange={(e) => {
                  setEndsOn(e.target.value);
                  setError("");
                }}
              />
            </Field>
          </div>
          <label className="vac-opt">
            <input type="radio" name="vac-mode" checked={mode === "open"} onChange={() => setMode("open")} />
            {t("vacation.mode.open")}
          </label>
        </fieldset>
        {openLeads > 0 && (
          <label className="check vac-release">
            <input type="checkbox" checked={release} onChange={(e) => setRelease(e.target.checked)} />
            <span>
              {t(target ? "vacation.releaseFor" : "vacation.release", { n: openLeads })}
              <span className="field-h">{t("vacation.release.hint")}</span>
            </span>
          </label>
        )}
        {error && mode === "open" && (
          <p className="field-err" role="alert">
            <Icon name="warn" size={14} /> {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

type T = ReturnType<typeof useLang>["t"];
type ToastFn = ReturnType<typeof useCrm>["toast"];

/**
 * Tatili bitirir; onay sorulmaz (geri alınabilir): 20 sn'lik "Geri al" eski bitiş gününü geri yazar (lead'ler havuza
 * yeniden bırakılmaz).
 */
export async function endVacation(p: {
  target?: { userId: string; name: string } | undefined;
  previous: VacationStatusDto | null;
  toast: ToastFn;
  t: T;
  errText: (e: unknown) => string;
}): Promise<boolean> {
  const { target, previous, toast, t, errText } = p;
  try {
    const next = target ? await vacationApi.endFor(target.userId) : await vacationApi.end();
    if (target) void refreshVacations();
    else applyMine(next);
    const prevEnd = previous?.endsOn ?? null;
    const undoable = !prevEnd || prevEnd >= teamToday();
    toast(target ? t("vacation.endedFor", { name: target.name }) : t("vacation.ended"), {
      ...(undoable
        ? {
            action: {
              label: t("vacation.undo"),
              run: () => {
                const body = { endsOn: prevEnd, releaseOpenLeads: false };
                (target ? vacationApi.startFor(target.userId, body) : vacationApi.start(body))
                  .then((s) => (target ? void refreshVacations() : applyMine(s)))
                  .catch((e: unknown) => toast(errText(e), { bad: true }));
              },
            },
          }
        : {}),
    });
    return true;
  } catch (e) {
    toast(errText(e), { bad: true });
    return false;
  }
}
