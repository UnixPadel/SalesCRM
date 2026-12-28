import type { Tone } from "../components/ui";
import type { StageCodeDto } from "../modules/sales-pipeline/api/dto";

/** Aşama ve müşteri durumu seçeneklerinin görünüşü: dolgu rengi (`.fill-*`, tracking.css) ve simge. */
export interface ChoiceLook {
  icon: string;
  fill: string;
}

export const STAGE_TONE: Record<StageCodeDto, string> = {
  NEW: "slate",
  CONTACTED: "slate",
  QUALIFIED: "green",
  PROPOSAL: "blue",
  WON: "amber",
  LOST: "red",
};
const STAGE_ICON: Record<StageCodeDto, string> = {
  NEW: "inbox",
  CONTACTED: "phone",
  QUALIFIED: "edit",
  PROPOSAL: "flame",
  WON: "trophy",
  LOST: "ban",
};
export const stageLook = (code: StageCodeDto): ChoiceLook => ({ icon: STAGE_ICON[code], fill: STAGE_TONE[code] });

export const STATUS_TONE: Record<string, Tone> = {
  interested: "info",
  not_interested: "bad",
  project_phase: "neutral",
  collecting_prices: "warn",
  buyer_ready: "ok",
  waiting_proposal: "warn",
};
export const STATUS_ICON: Record<string, string> = {
  interested: "checkCircle",
  not_interested: "ban",
  project_phase: "ruler",
  collecting_prices: "tag",
  buyer_ready: "star",
  waiting_proposal: "clock",
};
const STATUS_FILL: Record<Tone, string> = { info: "info", bad: "red", neutral: "slate", warn: "warn", ok: "green" };

/** Müşteri durumu; boş durum dolgusuz çizilir. */
export const statusLook = (status: string | null): ChoiceLook =>
  status
    ? { icon: STATUS_ICON[status] ?? "tag", fill: STATUS_FILL[STATUS_TONE[status] ?? "neutral"] }
    : { icon: "x", fill: "none" };
