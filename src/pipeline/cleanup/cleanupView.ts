/**
 * Lead temizliği grubunun görünümü (2026-12-15): sıra, renk, simge ve iş tarifi. Grup kuralı sunucudadır
 * (`domain/cleanup.ts`); burada yalnız gösterim var. Saf: React yok.
 */
import type { Tone } from "../../components/ui";
import type { CleanupSegmentDto } from "../../modules/sales-pipeline/api/dto";

/** Ekrandaki sıra = iş önceliği (adım 1, sonra 2A, 2B, 2D, 2C, bekleyen, 2F). */
export const SEGMENT_ORDER: readonly CleanupSegmentDto[] = [
  "new",
  "no_next_step",
  "unreached",
  "hot",
  "stale",
  "parked",
  "on_track",
];

export const SEGMENT_TONE: Readonly<Record<CleanupSegmentDto, Tone>> = {
  new: "warn",
  no_next_step: "bad",
  unreached: "warn",
  hot: "info",
  stale: "neutral",
  parked: "neutral",
  on_track: "ok",
};

export const SEGMENT_ICON: Readonly<Record<CleanupSegmentDto, string>> = {
  new: "inbox",
  no_next_step: "clock",
  unreached: "phone",
  hot: "flame",
  stale: "alarm",
  parked: "calendar",
  on_track: "check",
};

/** Hedefi sıfır olan gruplar (ilerleme ekranında "hedef 0" yazar). */
export const ZERO_TARGET: readonly CleanupSegmentDto[] = ["new", "no_next_step"];

/** Lead listesi süzgeci: `#/list?f_cleanup=<grup>` (sütun anahtarı `listColumns`'ta). */
export const CLEANUP_PARAM = "f_cleanup";
