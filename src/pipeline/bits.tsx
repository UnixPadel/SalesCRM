import { Icon } from "../components/ui";
import { countryName, flagOf } from "../domain/constants";
import { useLang } from "../i18n";
import type { LeadDto, StageCodeDto } from "../modules/sales-pipeline/api/dto";
import { LIVE_SOURCES, OLD_FORM_SOURCE } from "./boardFilter";
import { sourceText } from "./contact/trackingView";
import { ageTone, useReference, useSince } from "./hooks";

/** Küçük, paylaşılan parçalar: kaynak rozeti, ülke, aşama etiketi, "geleli" sayacı. */

const SOURCE_ICON: Record<LeadDto["source"], string> = {
  meta_form: "tag",
  google_form: "globe",
  web_form: "mail",
  manual: "edit",
  import: "file",
  campaign_sheet: "file",
};

/**
 * Kaynak rozeti; lead verilirse kökeni de yazar ("Excel · Instagram", "Form tablosu · Facebook") [U-M8]. Kampanya
 * Exceli lead'inde kısa "Eski form" yazar, tam kaynak adı ipucundadır (liste, pano ve lead sayfası ortak).
 */
export function SourceBadge({
  source,
  lead,
}: {
  source: LeadDto["source"];
  lead?: Pick<LeadDto, "source" | "extraAnswers" | "adSurface">;
}) {
  const { t } = useLang();
  const old = source === OLD_FORM_SOURCE;
  const name = t(old ? "source.oldForm" : `source.${source}`);
  return (
    <span className={"src-badge src-" + source} title={old ? t(`source.${source}`) : undefined}>
      <Icon name={SOURCE_ICON[source]} size={13} />
      {lead ? sourceText(lead, t, name) : name}
    </span>
  );
}

/**
 * Eski form süzgeci (liste ve pano ortak): iki seçenek tek bitişik grupta, öteki hızlı süzgeçlerden ayrı renk ve
 * biçimde. İkisi de `source` yazar: biri basılınca öteki kalkar, basılı olana yeniden basınca süzgeç kalkar ("").
 */
export function OldFormFilter({ source, onChange }: { source: string; onChange: (source: string) => void }) {
  const { t } = useLang();
  const option = (value: string, label: string, icon: string) => (
    <button type="button" aria-pressed={source === value} onClick={() => onChange(source === value ? "" : value)}>
      <Icon name={icon} size={14} /> {label}
    </button>
  );
  return (
    <div className="old-form-filter" role="group" aria-label={t("list.quick.oldFormGroup")}>
      {option(OLD_FORM_SOURCE, t("list.quick.oldForm"), "file")}
      {option(LIVE_SOURCES, t("list.quick.noOldForm"), "eyeOff")}
    </div>
  );
}

export function Country({ code }: { code: string | null }) {
  const { t } = useLang();
  if (!code) return <span className="muted">{t("common.unknown")}</span>;
  return (
    <span className="country" title={countryName(code)}>
      <span className="flag" aria-hidden="true">
        {flagOf(code)}
      </span>
      {code}
    </span>
  );
}

export const STAGE_TONE: Record<StageCodeDto, string> = {
  NEW: "slate",
  CONTACTED: "slate",
  QUALIFIED: "green",
  PROPOSAL: "blue",
  WON: "amber",
  LOST: "red",
};

export function StageTag({ code }: { code: StageCodeDto }) {
  const { stageName } = useReference();
  return <span className={"stage-tag tone-" + STAGE_TONE[code]}>{stageName(code)}</span>;
}

export function Age({ lead, now }: { lead: LeadDto; now: number }) {
  const since = useSince();
  const { t } = useLang();
  const tone = ageTone(lead, now);
  const title = tone === "bad" ? t("inbox.untouched24h") : tone === "warn" ? t("inbox.untouched1h") : undefined;
  return (
    <span className={"age" + (tone ? " age-" + tone : "")} title={title}>
      {tone && <Icon name={tone === "bad" ? "flame" : "clock"} size={13} />}
      {since(lead.createdAt, now)}
    </span>
  );
}
