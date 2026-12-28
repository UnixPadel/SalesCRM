/**
 * Faz 7g satış takip okuma sözleşmesi (iş emri §4.5): temas özeti, uyarılar, Temas geçmişi, Özet rapor, referans
 * listeleri. Tarayıcı da tip olarak içe aktarır; `dto.ts` yeniden dışa açar (bu dosya yalnız `dto.codes.ts`'i alır). Alan adları domain ile aynıdır.
 */
import type { ActivityOutcomeDto, ActivityTypeDto, LeadSourceDto, StageCodeDto } from "./dto.codes";

export interface ChannelFactsDto {
  count: number;
  firstAt: string;
  lastAt: string;
  firstReplyAt: string | null;
  firstReplyEstimated: boolean;
}

export type ContactStateDto = "contacted" | "legacy" | "never";

export interface ContactSummaryDto {
  state: ContactStateDto;
  count: number;
  firstAt: string | null;
  firstAtEstimated: boolean;
  lastAt: string | null;
  lastAtEstimated: boolean;
  lastOutcome: ActivityOutcomeDto | null;
  lastType: ActivityTypeDto | null;
  replied: boolean;
  firstReplyAt: string | null;
  channels: Partial<Record<ActivityTypeDto, ChannelFactsDto>>;
  proposalContactAt: string | null;
}

export interface ProposalFactsDto {
  given: boolean;
  at: string | null;
  via: "stage" | "contact" | null;
}

export interface DataWarningDto {
  code: string;
  severity: "warn" | "info";
  checked: boolean;
  params?: Record<string, string>;
}

/** Liste ve panodaki lead'e eklenen izleme bilgisi. Uyarılar izleyene göre süzülmüştür. */
export interface LeadTrackingDto {
  contact: ContactSummaryDto;
  proposal: ProposalFactsDto;
  warnings: DataWarningDto[];
  hot: boolean;
}

export interface TrackingCountsDto {
  lead: number;
  mailSent: number;
  whatsappSent: number;
  neverReached: number;
  legacyNoContact: number;
  contacted: number;
  replied: number;
  proposalGiven: number;
  buyers: number;
  reachRate: number | null;
  replyRate: number | null;
  proposalRate: number | null;
}

export interface OwnerRowDto extends TrackingCountsDto {
  /** null = ortak havuz. */
  ownerId: string | null;
}

export type StatusKeyDto =
  "interested" | "not_interested" | "project_phase" | "collecting_prices" | "buyer_ready" | "waiting_proposal" | "none";

/** GET /reports/tracking */
export interface TrackingReportDto {
  scope: {
    from: string | null;
    to: string | null;
    source: LeadSourceDto | null;
    campaign: string | null;
    owner: string | null;
    scope: "excel" | null;
    repScoped: boolean;
    counts: { all: number; excel: number };
  };
  header: { firstLeadAt: string | null; lastLeadAt: string | null; reportDate: string };
  basics: {
    total: number;
    mailSent: number;
    whatsappSent: number;
    neverReached: number;
    legacyNoContact: number;
    replied: number;
    proposalGiven: number;
    buyers: number;
    share: Record<"mailSent" | "whatsappSent" | "neverReached" | "replied" | "proposalGiven" | "buyers", number>;
  };
  byOwner: OwnerRowDto[];
  byOwnerTotal: TrackingCountsDto;
  poolBreakdown: (TrackingCountsDto & { excelOwner: string | null })[];
  statusByOwner: { ownerId: string | null; counts: Record<StatusKeyDto, number>; total: number }[];
  statusTotal: { counts: Record<StatusKeyDto, number>; total: number };
  /** Yalnız en az bir lead'in istediği ürünler; ad `/reference.products`'tan. */
  products: {
    productId: number;
    preferred: number;
    amongProposals: number;
    shareOfProposals: number | null;
    amongBuyers: number;
    totalQty: number;
  }[];
  closingPotential: number;
  byInstallTimeline: {
    timeline: "m0_3" | "m3_6" | "m6_12" | "researching" | null;
    lead: number;
    neverReached: number;
    legacyNoContact: number;
    replied: number;
    proposalGiven: number;
    neverRate: number | null;
  }[];
  campaigns: string[];
}

export interface ResponseRowDto {
  /** null = ortak havuz (toplam satırında da null). */
  ownerId: string | null;
  leads: number;
  responded: number;
  waiting: number;
  avgHours: number | null;
  medianHours: number | null;
  within24: number;
  eligible24: number;
  rate24: number | null;
}

/** GET /reports/response (A5): ilk yanıt süresi; süre temasın sisteme girildiği saatten. */
export interface ResponseReportDto {
  scope: { from: string | null; to: string | null; source: LeadSourceDto | null; repScoped: boolean };
  rows: ResponseRowDto[];
  total: ResponseRowDto;
}

export type LostCheckRuleDto =
  "no_contact" | "price_without_proposal" | "unqualified_after_qualified" | "no_response_but_replied";

/** GET /reports/lost-check (A4): çelişkili kayıp kayıtları; yalnız yönetici. */
export interface LostCheckReportDto {
  scope: { from: string | null; to: string | null; owner: string | null };
  lostTotal: number;
  flaggedTotal: number;
  counts: Record<LostCheckRuleDto, number>;
  rows: {
    leadId: string;
    fullName: string;
    company: string;
    userId: string | null;
    lostAt: string;
    reasonCode: string | null;
    note: string | null;
    rules: LostCheckRuleDto[];
  }[];
}

export interface TeamCountsDto {
  received: number;
  open: number;
  neverReached: number;
  overdue: number;
  weekContacts: number;
  won: number;
  wonEur: number;
}

export interface TeamOwnerRowDto extends TeamCountsDto {
  ownerId: string;
  /** Ortalamaya giren ekip üyesi mi (aktif ve lead taşıyan). */
  counted: boolean;
  receivedDev: number | null;
  openDev: number | null;
}

export interface TeamAverageDto {
  avg: number | null;
  min: number | null;
  max: number | null;
}

/** Sabit sürelerde gelen lead: son 24 saat, son 7 ve 30 gün; `perDay` = `d30 / 30` (yuvarlanmamış). */
export interface IntakeCountsDto {
  h24: number;
  d7: number;
  d30: number;
  perDay: number;
}

export interface IntakeOwnerRowDto extends IntakeCountsDto {
  ownerId: string;
}

/** Gelen lead tabloları (2026-12-03): dönem süzgecinden bağımsız. */
export interface TeamIntakeDto {
  /** Lead listesi `f_created` aralıkları, uçlar dahil: `h24` ISO an, `d7` ve `d30` YYYY-MM-DD. */
  windows: Record<"h24" | "d7" | "d30", { from: string; to: string }>;
  rows: IntakeOwnerRowDto[];
  pool: IntakeCountsDto;
  total: IntakeCountsDto;
}

/** GET /reports/team (2026-12-01): lead dağılımı, satışçı karnesi, haftalık lead akışı; yalnız yönetici. */
export interface TeamReportDto {
  scope: { from: string | null; to: string | null };
  kpis: {
    received: number;
    assigned: number;
    repCount: number;
    receivedPerRep: TeamAverageDto;
    openPerRep: TeamAverageDto;
    poolOpen: number;
    poolOldestDays: number | null;
  };
  rows: TeamOwnerRowDto[];
  pool: TeamCountsDto;
  total: TeamCountsDto;
  week: { key: string; start: string; end: string };
  leadFlow: {
    week: string;
    start: string;
    current: boolean;
    count: number;
    bySource: Partial<Record<LeadSourceDto, number>>;
  }[];
  intake: TeamIntakeDto;
  thresholds: { deviation: number; neverReached: number; overdue: number };
}

/** /reference'a Faz 7g'de eklenen listeler (arayüz kural yazmaz, kodu buradan okur). */
export interface TrackingReferenceDto {
  activityTypes: ActivityTypeDto[];
  contactChannels: ActivityTypeDto[];
  /** Aşama kapısı: temas kaydı olmayan lead bu aşamalara kanal ve tarih girilerek geçer. */
  contactStages: StageCodeDto[];
  activityOutcomes: ActivityOutcomeDto[];
  outcomeDisplayOrder: ActivityOutcomeDto[];
  replyOutcomes: ActivityOutcomeDto[];
  contactRules: {
    /** Kanalın varsayılan sonucu (diyalog açılışı ve kanal değişimi). */
    defaultOutcome: Record<ActivityTypeDto, ActivityOutcomeDto>;
    repliedFlagOutcomes: ActivityOutcomeDto[];
    repliedDefaultTypes: ActivityTypeDto[];
    statusOutcomes: ActivityOutcomeDto[];
    /**
     * Pano kuralı (2026-12-01): durum → lead'in ileri taşınacağı aşama (yalnız ileri, kapanmış lead'e dokunmaz; sunucu
     * `stageForStatus` ile aynısını uygular). Listede olmayan durum aşamaya dokunmaz.
     */
    statusStages: Partial<Record<string, StageCodeDto>>;
    /** Kaybedildi'ye taşıyan durumun önseçili kayıp nedeni (İlgisiz → İlgilenmiyor, 2026-12-03). */
    statusLostReasons: Partial<Record<string, string>>;
    noNextTargets: StageCodeDto[];
    noteMax: number;
    minContactDate: string;
    futureToleranceMinutes: number;
    /** Açık kalan lead'de, başka açık iş yoksa sonraki takip zorunlu (lead temizliği). */
    requireNextStep: boolean;
    /** Dönüş sayılan sonuçlar (`replyOutcomes` ile aynı): bu kayıt dönüşse zincir durur, sonraki adım istenir. */
    replyOutcomes: ActivityOutcomeDto[];
  };
  timeZone: string;
  customerStatuses: { code: string; tone: string; icon: string }[];
  installSites: string[];
  installTimelines: { code: string; heat: string }[];
  customerProfiles: string[];
  courtCountBands: string[];
  /** Ürün listesi (kullanımdan kalkanlar dahil), dosyadaki sırayla. */
  products: { id: number; name: string; active: boolean }[];
  productQtyMax: number;
  warningCodes: { code: string; severity: "warn" | "info"; repVisible: boolean }[];
  importIssueCodes: string[];
  permissions: { repsEditProducts: boolean };
}

/** Lead detayında geri alınabilir temas kayıtları (pencere içindekiler). */
export interface ContactLogRefDto {
  id: string;
  activityId: string | null;
  createdAt: string;
  undoUntil: string;
  canUndo: boolean;
}
