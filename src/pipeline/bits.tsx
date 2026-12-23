import { useId } from "react";
import { Icon } from "../components/ui";
import { countryName, flagOf } from "../domain/constants";
import { useLang } from "../i18n";
import type { LeadDto, StageCodeDto } from "../modules/sales-pipeline/api/dto";
import { LIVE_SOURCES, OLD_FORM_SOURCE } from "./boardFilter";
import { STAGE_TONE, stageLook } from "./choiceLook";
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
 * Eski form süzgeci (liste ve pano ortak): görünür etiketli üçlü tek seçim; hangisinin geçerli olduğu hep görünür.
 * `source` yazar; "Tümü" kaynak süzgecini kaldırır. Panodan başka bir kaynak seçiliyse hiçbiri basılı görünmez.
 */
export function OldFormFilter({ source, onChange }: { source: string; onChange: (source: string) => void }) {
  const { t } = useLang();
  const id = useId();
  const option = (value: string, label: string) => (
    <button type="button" aria-pressed={source === value} onClick={() => onChange(value)}>
      {label}
    </button>
  );
  return (
    <div className="old-form-filter" role="group" aria-labelledby={id}>
      <span id={id}>{t("list.quick.oldFormGroup")}</span>
      <div className="seg">
        {option("", t("list.quick.oldFormAll"))}
        {option(OLD_FORM_SOURCE, t("list.quick.oldFormOnly"))}
        {option(LIVE_SOURCES, t("list.quick.oldFormHide"))}
      </div>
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

export function StageTag({ code }: { code: StageCodeDto }) {
  const { stageName } = useReference();
  const look = stageLook(code);
  return (
    <span className={"stage-tag tone-" + look.fill}>
      <Icon name={look.icon} size={13} /> {stageName(code)}
    </span>
  );
}

/**
 * Lead'in panodaki sütunu, pano başlığındaki numaralı daireyle (1–6, sütun renginde); adı ipucunda ve ekran okuyucuda.
 * Lead listesinin sabit ad sütununda: geniş tablo sağa kaydırılsa da görünür.
 */
export function StageMark({ code }: { code: StageCodeDto }) {
  const { t } = useLang();
  const { ref, stageName } = useReference();
  const no = (ref?.stages.findIndex((s) => s.code === code) ?? -1) + 1;
  if (!no) return null;
  const text = t("stage.menu", { stage: stageName(code) });
  return (
    <span className={"stage-mark fill-" + STAGE_TONE[code]} title={text}>
      <span aria-hidden="true">{no}</span>
      <span className="sr-only">{text}</span>
    </span>
  );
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
