import { isTerminal, stageIndex, type StageCode } from "./stage";

/**
 * Lead profili (Faz 7g, ADR-0014): müşteri durumu (D1) ve formdan gelen cevaplar (D5) kod listeleri.
 * Kodlar sabittir ve DB CHECK'leriyle aynıdır (migration 0012, 0036); görünen ad yalnız `src/i18n`'dedir.
 * Sıra Excel LİSTELER sırasıdır (iş emri §3.2); `waiting_proposal` (Teklif bekliyor, 2026-12-28) Excel'de yoktur.
 */

/** Müşteri durumu (Excel N sütunu); aşamadan bağımsızdır. NULL = "Durum girilmedi". */
export const CUSTOMER_STATUSES = [
  "interested",
  "not_interested",
  "project_phase",
  "collecting_prices",
  "buyer_ready",
  "waiting_proposal",
] as const;
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];
export const isCustomerStatus = (v: unknown): v is CustomerStatus =>
  typeof v === "string" && (CUSTOMER_STATUSES as readonly string[]).includes(v);

/** Ton ve ikon anahtarı: renk tek başına anlam taşımaz, her kodun ikonu ve metni var [K-M2]. */
export type StatusTone = "info" | "bad" | "neutral" | "warn" | "ok";
export const CUSTOMER_STATUS_STYLE: Readonly<Record<CustomerStatus, { tone: StatusTone; icon: string }>> = {
  interested: { tone: "info", icon: "checkCircle" },
  not_interested: { tone: "bad", icon: "ban" },
  project_phase: { tone: "neutral", icon: "ruler" },
  collecting_prices: { tone: "warn", icon: "tag" },
  buyer_ready: { tone: "ok", icon: "star" },
  waiting_proposal: { tone: "warn", icon: "clock" },
};

/**
 * Müşteri durumu → pano (2026-12-01, ADR-0017; ADR-0014 D1'e ek): olumlu durum lead'i "Üzerinde çalışılıyor"a taşır.
 * Yalnız ileri gider: lead o aşamada ya da ilerisindeyse (kapanmışsa da) hiçbir şey olmaz; durum sonradan değişse de
 * aşama geri gitmez. İçe aktarma ve Excel eşitlemesi olumlu durumda bu kuralı uygulamaz (D10).
 *
 * "İlgisiz" lead'i Kaybedildi'ye taşır (2026-12-03): neden ve not zorunludur, notsuz durum da yazılmaz. Açık aşamada
 * "İlgisiz" lead olmaz; Excel'den gelen de taşınır (not `EXCEL_LOST_NOTE`). Kazanıldı'ya dokunulmaz.
 */
export const STATUS_STAGE_RULES: Readonly<Partial<Record<CustomerStatus, StageCode>>> = {
  interested: "QUALIFIED",
  project_phase: "QUALIFIED",
  collecting_prices: "QUALIFIED",
  buyer_ready: "QUALIFIED",
  waiting_proposal: "QUALIFIED",
  not_interested: "LOST",
};

/** Kaybedildi'ye taşıyan durumun önseçili kayıp nedeni (`lost_reasons`, migration 0033). */
export const STATUS_LOST_REASONS: Readonly<Partial<Record<CustomerStatus, string>>> = {
  not_interested: "not_interested",
};
/** Excel'den gelen "İlgisiz": not sorulamaz, bu metin yazılır. */
export const EXCEL_LOST_NOTE = "Excel'de İlgisiz işaretli.";

/** Açık aşamada tutulamayan durum: yalnız Kaybedildi'ye geçişle yazılır, lead yeniden açılırsa boşalır. */
export const statusNeedsLost = (status: CustomerStatus | null, stage: StageCode): boolean =>
  status !== null && STATUS_STAGE_RULES[status] === "LOST" && !isTerminal(stage);

/** Bu durum seçilince lead'in geçeceği aşama; geçiş yoksa null. */
export function stageForStatus(status: CustomerStatus | null, current: StageCode): StageCode | null {
  if (status === null) return null;
  const target = STATUS_STAGE_RULES[status];
  if (!target || isTerminal(current) || stageIndex(current) >= stageIndex(target)) return null;
  return target;
}

/** Kurulum yeri (Excel AD). */
export const INSTALL_SITES = [
  "covered_court",
  "no_site_yet",
  "indoor_hall",
  "beach_windy",
  "rooftop",
  "existing_ground",
  "other",
] as const;
export type InstallSite = (typeof INSTALL_SITES)[number];
export const isInstallSite = (v: unknown): v is InstallSite =>
  typeof v === "string" && (INSTALL_SITES as readonly string[]).includes(v);

/** Kurulum zamanı (Excel AE); yalnız "3 ay içinde" sıcak lead'dir. */
export const INSTALL_TIMELINES = ["m0_3", "m3_6", "m6_12", "researching"] as const;
export type InstallTimeline = (typeof INSTALL_TIMELINES)[number];
export const isInstallTimeline = (v: unknown): v is InstallTimeline =>
  typeof v === "string" && (INSTALL_TIMELINES as readonly string[]).includes(v);

export type TimelineHeat = "hot" | "warm" | "cool" | "cold";
const HEAT: Readonly<Record<InstallTimeline, TimelineHeat>> = {
  m0_3: "hot",
  m3_6: "warm",
  m6_12: "cool",
  researching: "cold",
};
export const timelineHeat = (t: InstallTimeline | null): TimelineHeat | null => (t === null ? null : HEAT[t]);

/** Müşteri profili (Excel AF). */
export const CUSTOMER_PROFILES = [
  "investor",
  "club_operator",
  "private_home",
  "public_facility",
  "hospitality_residential",
  "distributor",
] as const;
export type CustomerProfile = (typeof CUSTOMER_PROFILES)[number];
export const isCustomerProfile = (v: unknown): v is CustomerProfile =>
  typeof v === "string" && (CUSTOMER_PROFILES as readonly string[]).includes(v);

/** Kort sayısı bandı (Excel AG); formda kesin sayı varsa `court_count` ayrıca dolar. */
export const COURT_COUNT_BANDS = ["1", "2_3", "4_6", "7_plus"] as const;
export type CourtCountBand = (typeof COURT_COUNT_BANDS)[number];
export const isCourtCountBand = (v: unknown): v is CourtCountBand =>
  typeof v === "string" && (COURT_COUNT_BANDS as readonly string[]).includes(v);

/** Kesin kort sayısının bandı: 1 → "1", 2–3 → "2_3", 4–6 → "4_6", ≥ 7 → "7_plus"; 1'den küçük ya da tam sayı değilse null. */
export function bandForCount(n: number): CourtCountBand | null {
  if (!Number.isInteger(n) || n < 1) return null;
  if (n === 1) return "1";
  if (n <= 3) return "2_3";
  if (n <= 6) return "4_6";
  return "7_plus";
}

/** Reklam yüzeyi opak koddur (`ig`, `fb`, `web`…); etiketi yalnız `src/i18n` `surface.*` bilir. */
export const AD_SURFACE_RE = /^[a-z0-9_]{1,32}$/;
export const isAdSurface = (v: unknown): v is string => typeof v === "string" && AD_SURFACE_RE.test(v);

/** Sıcak lead: kurulum "3 ay içinde" ve aşama açık. */
export const isHotLead = (lead: { installTimeline: InstallTimeline | null; currentStage: StageCode }): boolean =>
  lead.installTimeline === "m0_3" && !isTerminal(lead.currentStage);
