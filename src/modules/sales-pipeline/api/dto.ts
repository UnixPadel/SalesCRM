/**
 * API sözleşmesi: arayüz yalnız bu tipleri bilir. Tarihler ISO metin; para { amount, currency }.
 * Bu dosya tarayıcı tarafından da import edilir (tip olarak); Node'a bağımlılığı yoktur.
 */
import type {
  ActivityOutcomeDto,
  ActivityTypeDto,
  LeadSourceDto,
  StageCodeDto,
  StageEventOriginDto,
} from "./dto.codes";
import type { ContactLogRefDto, LeadTrackingDto, TrackingReferenceDto } from "./dto.tracking";

export type * from "./dto.codes";
// Faz 7g okuma sözleşmesi (yaprak + bu dosyanın kullandıkları); temas kaydı yazma sözleşmesi `dto.contact.ts`'te.
export type * from "./dto.tracking";

export interface LeadDto {
  id: string;
  source: LeadSourceDto;
  platformLeadId: string | null;
  formId: string | null;
  personId: string;
  fullName: string;
  email: string | null;
  phoneE164: string | null;
  country: string | null;
  city: string;
  company: string;
  productInterest: string;
  campaign: {
    campaignId: string | null;
    campaignName: string | null;
    adsetId: string | null;
    adsetName: string | null;
    adId: string | null;
    adName: string | null;
  };
  assignedUserId: string | null;
  currentStage: StageCodeDto;
  isTest: boolean;
  notes: string;
  extraAnswers: Record<string, unknown>;
  /** Fırsat alanları (Faz 6b). */
  courtCount: number | null;
  courtModel: string;
  /** YYYY-MM-DD ya da null. */
  expectedCloseDate: string | null;
  /** Kuruluş bağı (Faz 6d). */
  organizationId: string | null;
  /** Satış takip alanları (Faz 7g, ADR-0014). Müşteri durumu aşamadan bağımsız; null = "Durum girilmedi". */
  customerStatus: CustomerStatusDto | null;
  products: ProductPrefsDto;
  /** Form cevapları (intake doldurur, yönetici düzeltir). */
  installSite: InstallSiteDto | null;
  installTimeline: InstallTimelineDto | null;
  customerProfile: CustomerProfileDto | null;
  courtCountBand: CourtCountBandDto | null;
  /** Reklam yüzeyi, opak kod; etiketi `src/i18n` `surface.*`. */
  adSurface: string | null;
  /** Müşteriye özel çalışma para birimi; null = görünüm para birimi. */
  currency: string | null;
  /** "Kontrol edildi" denen veri uyarısı kodları. */
  checkedWarnings: string[];
  /** Temas geçmişi bilinmeyen eski kayıt ("Kayıt yok (eski)"). */
  contactHistoryUnknown: boolean;
  createdAt: string;
  updatedAt: string;
  /** Yöneticinin silmesi (migration 0024); yalnız "Silinenler" listesinde dolu gelir. */
  deletion?: LeadDeletionDto | null;
}

export interface LeadDeletionDto {
  at: string;
  by: string | null;
  reason: string;
}

/** `DELETE /leads/:id` gövdesi: gerekçe zorunlu (en az 3 karakter). Yalnız yönetici. */
export interface DeleteLeadBody {
  reason: string;
}

/** Faz 7g kod listeleri; domain sabitleriyle eşliği `tests/types/dto-parity.test.ts` denetler. */
export type CustomerStatusDto =
  "interested" | "not_interested" | "project_phase" | "collecting_prices" | "buyer_ready" | "waiting_proposal";
export type InstallSiteDto =
  "covered_court" | "no_site_yet" | "indoor_hall" | "beach_windy" | "rooftop" | "existing_ground" | "other";
export type InstallTimelineDto = "m0_3" | "m3_6" | "m6_12" | "researching";
export type CustomerProfileDto =
  "investor" | "club_operator" | "private_home" | "public_facility" | "hospitality_residential" | "distributor";
export type CourtCountBandDto = "1" | "2_3" | "4_6" | "7_plus";

/** Lead'in istediği ürün: ürün listesindeki numara ve adet (1–29). */
export interface LeadProductDto {
  productId: number;
  qty: number;
}

/** Lead'in ürünleri, ürün numarasına göre sıralı; boş dizi = ürün girilmemiş. */
export type ProductPrefsDto = LeadProductDto[];

/** Ürün listesindeki ürün (yönetim → Ürün listesi; `/reference.products`). */
export interface CatalogProductDto {
  id: number;
  name: string;
  /** false = kullanımdan kalktı: eski lead'lerde görünür, yeni lead'e eklenmez. */
  active: boolean;
}

/** POST /products/import: dosyadan okunan satırlar; `skip` listeye alınmayacak yeni ürün numaraları. */
export interface CatalogImportBody {
  rows: { id: number; name: string }[];
  skip?: number[];
  /** true (varsayılan): yalnız planı döndürür; false: uygular. */
  dryRun?: boolean;
}

export interface CatalogImportResultDto {
  added: { id: number; name: string }[];
  renamed: { id: number; from: string; to: string }[];
  deactivated: { id: number; name: string }[];
  reactivated: { id: number; name: string }[];
  unchanged: number;
  applied: boolean;
}

export type OrganizationTypeDto = "club" | "investor" | "distributor" | "contractor" | "other";

export interface OrganizationDto {
  id: string;
  name: string;
  type: OrganizationTypeDto;
  country: string | null;
  website: string;
  notes: string;
  /** Faz 7d: arşivlendiyse zamanı. */
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** POST /organizations (name zorunlu) ve PATCH /organizations/:id (yalnız gönderilenler). */
export interface OrganizationBody {
  name?: string;
  type?: OrganizationTypeDto;
  country?: string | null;
  website?: string | null;
  notes?: string | null;
}

export interface PersonDto {
  id: string;
  fullName: string;
  emailNormalized: string | null;
  phoneE164: string | null;
  country: string | null;
  company: string;
  organizationId: string | null;
  /** Faz 7d: başka kişiye birleştirildiyse o kişinin kimliği (yalnız aramada görünür). */
  mergedIntoId: string | null;
  createdAt: string;
}

/** GET /organizations?q= — kuruluş + kişi sayısı + görünür lead özetleri. */
export interface OrganizationSummaryDto {
  organization: OrganizationDto;
  personCount: number;
  leadCount: number;
  openCount: number;
  wonCount: number;
  openTotalEur: number;
}

/** GET /persons?q=&organizationId= — kişi + kuruluş adı + görünür lead'leri. */
export interface PersonSummaryDto {
  person: PersonDto;
  organization: { id: string; name: string; archived: boolean } | null;
  leads: LeadListDto[];
}

/** PATCH /leads/:id/contact — ad, e-posta, telefon; "" ya da null alanı boşaltır (ikisinden biri kalmalı). */
export interface UpdateContactBody {
  fullName?: string;
  email?: string | null;
  phone?: string | null;
}

/** GET /search?q= — üst menü araması. */
export interface SearchDto {
  leads: LeadDto[];
  persons: PersonDto[];
  organizations: OrganizationDto[];
}

export interface StageEventDto {
  id: string;
  leadId: string;
  changeId: string;
  stageCode: StageCodeDto;
  occurredAt: string;
  sequence: number;
  actorUserId: string | null;
  origin: StageEventOriginDto;
  value: { amount: number; currency: string } | null;
  lostReasonCode: string | null;
  /** Kaybedildi açıklaması; eski ve içe aktarılan olaylarda null ya da yok. */
  lostNote?: string | null;
  qualificationAnswers: Record<string, boolean> | null;
  /** Nitelikli ayrıntıları; eski ve otomatik doldurulan olaylarda null ya da yok. */
  qualificationDetails?: QualificationDetailsDto | null;
  undoneAt: string | null;
  /** Lead ayrıntısında: değişiklik toplu işlemle yapıldı. */
  bulk?: boolean;
  /** Toplu değişiklik başkasının lead'inde yapıldıysa lead'in o anki sorumlusu; yapan `actorUserId`. */
  behalfOf?: string | null;
}

/** Nitelikli sorularına "evet" denince zorunlu ayrıntılar: kurulumda ay sayısı ya da belli ay (tam olarak biri). */
export interface QualificationDetailsDto {
  budgetAmount: number;
  budgetCurrency: string;
  site: string;
  /** 1–12. */
  installMonths: number | null;
  /** "YYYY-MM". */
  installMonth: string | null;
}

export interface ActivityDto {
  id: string;
  leadId: string;
  type: ActivityTypeDto;
  subject: string;
  dueAt: string;
  /** null = açık. */
  doneAt: string | null;
  notes: string;
  autoCreated: boolean;
  createdByUserId: string | null;
  createdAt: string;
  /** Temas alanları (Faz 7g); açık satırda boş. */
  outcome: ActivityOutcomeDto | null;
  customerReplied: boolean;
  resultNote: string;
  /** "Kaydeden". */
  doneByUserId: string | null;
  /** Tahmini temas zamanı ("≈"). */
  dateEstimated: boolean;
  logId: string | null;
  nextOfLogId: string | null;
}

/** Liste ve detaydaki lead: aktivite özeti ve satış takip bilgisiyle (Faz 7g). Komut yanıtları yalın LeadDto döner. */
export interface LeadListDto extends LeadDto, LeadTrackingDto {
  openActivities: number;
  nextActivity: { id: string; type: ActivityTypeDto; subject: string; dueAt: string } | null;
  /**
   * Zincirdeki sonraki hatırlatma (2026-12-07): `no_reply` dönüş zinciri, `lost` Kaybedildi zinciri; `hours` adımın
   * eşiği. Yalnız açık planlı iş yokken dolu.
   */
  followUp: FollowUpDto | null;
  /** Açık aşamada, açık aktivitesi ve zincir hatırlatması yok (kural 1). */
  rotting: boolean;
  /** Bulunduğu aşamaya giriş anı (ISO); kolon "ort. gün" ve karttaki gün sayacı bundan. */
  stageEnteredAt: string;
  /** Son geçerli tutar (Teklif ya da Kazanıldı); yoksa null. */
  value: { amount: number; currency: string } | null;
  /** Lead temizliği grubu (domain `cleanupInfo`); kazanılan ve kaybedilen lead'de null. */
  cleanup: CleanupInfoDto | null;
}

export type CleanupSegmentDto = "new" | "unreached" | "no_next_step" | "hot" | "parked" | "stale" | "on_track";

export interface CleanupInfoDto {
  segment: CleanupSegmentDto;
  ageDays: number;
  channelsTried: number;
  closeSuggested: boolean;
}

/** Kolon istatistiği (kural 4), filtrelenmiş kümeden. */
export interface ColumnStatsDto {
  stage: StageCodeDto;
  count: number;
  totalEur: number;
  avgDays: number;
  /** Kuru bilinmediği için toplama katılamayan tutar sayısı. */
  unconverted: number;
}

/**
 * Eskileri katlama (2026-12-01): kapanmış sütunlarda son `closedDays` gün. `old=1` ("Eskileri göster") ile `applied: false`, listeler boş.
 */
export interface BoardFoldDto {
  applied: boolean;
  closedDays: number;
  hiddenClosed: Partial<Record<StageCodeDto, number>>;
}

/** GET /board?owner=me|pool|<id>&country=TR&rotting=1&includeTest=1&old=1 */
export interface BoardDto {
  leads: LeadListDto[];
  /** Sütunun açıkta duran kartlarından (gönderilmeyen eskiler hariç). */
  columns: ColumnStatsDto[];
  fold: BoardFoldDto;
}

/** PATCH /leads/:id — yalnız gönderilen anahtarlar değişir; "" ya da null temizler. */
export interface UpdateLeadBody {
  courtCount?: number | string | null;
  courtModel?: string | null;
  expectedCloseDate?: string | null;
  company?: string | null;
  city?: string | null;
  productInterest?: string | null;
  notes?: string | null;
  /** Kuruluş bağı; null bağı kaldırır. */
  organizationId?: string | null;
  /** Faz 7g (yönetici; satışçıya ürünler yalnız `permissions.repsEditProducts` açıkken). */
  country?: string | null;
  products?: ProductPrefsDto;
  installSite?: InstallSiteDto | null;
  installTimeline?: InstallTimelineDto | null;
  customerProfile?: CustomerProfileDto | null;
  courtCountBand?: CourtCountBandDto | null;
  adSurface?: string | null;
  currency?: string | null;
}

export interface LeadDetailDto {
  lead: LeadListDto;
  organization: OrganizationDto | null;
  events: StageEventDto[];
  activities: ActivityDto[];
  allowedTransitions: StageCodeDto[];
  /** Yalnız yönetici: geri çekilebilecek önceki aşamalar. */
  rollbackTargets: StageCodeDto[];
  /** `contactLogId`: son aşama değişikliği temas kaydıyla yapıldıysa o kayıt; Geri al ikisini birlikte alır. */
  undo: { available: boolean; reason?: string; untilIso?: string; contactLogId?: string | null };
  /** Geri alınabilir temas kayıtları (Faz 7g). */
  contactLogs: ContactLogRefDto[];
}

export interface FollowUpDto {
  /** ISO tarih-saat. */
  at: string;
  source: "no_reply" | "lost";
  hours: number;
}

export interface AddActivityBody {
  type: ActivityTypeDto;
  subject?: string;
  /** ISO tarih-saat. */
  dueAt: string;
  notes?: string;
  /** Zincir tarihinin yerine geçen iş (2026-12-07): not zorunlu. */
  replacesFollowUp?: boolean;
}

export interface SetActivityDoneBody {
  done: boolean;
}

/**
 * `PATCH /activities/:id` (2026-11-25): yalnız gönderilen alanlar değişir. Açık işte tür, konu, vade, not; tamamlanmış
 * temasta (yalnız yönetici) tür, sonuç, "müşteri cevap verdi", görüşme notu ve tarih.
 */
export interface UpdateActivityBody {
  type?: ActivityTypeDto;
  subject?: string;
  /** ISO tarih-saat. */
  dueAt?: string;
  notes?: string;
  outcome?: ActivityOutcomeDto;
  customerReplied?: boolean;
  resultNote?: string;
  /** ISO tarih-saat. */
  doneAt?: string;
}

export interface TodayItemDto {
  activity: ActivityDto;
  lead: {
    id: string;
    fullName: string;
    company: string;
    country: string | null;
    currentStage: StageCodeDto;
    assignedUserId: string | null;
    customerStatus: string | null;
    /** Son temasın sonucu ve kanalı (Faz 7g). */
    lastOutcome?: ActivityOutcomeDto | null;
    lastType?: ActivityTypeDto | null;
  };
}

/** GET /reports?months=12 — raporlar (Faz 6c); aylar YYYY-MM, eskiden yeniye; tutarlar EUR. */
export interface ReportDto {
  months: string[];
  kpis: {
    openCount: number;
    openTotalEur: number;
    wonThisMonth: { count: number; totalEur: number };
    closedWon: number;
    closedLost: number;
    /** 0–1; kapanan yoksa null. */
    winRate: number | null;
  };
  wonByMonth: { month: string; count: number; totalEur: number }[];
  conversionByStage: { stage: StageCodeDto; reached: number; closed: number; won: number; rate: number | null }[];
  /** country: ISO-2 ya da "" (bilinmiyor). */
  openByCountry: { country: string; count: number; totalEur: number }[];
  /** code: lost_reasons.code ya da "unspecified". */
  lostReasons: { code: string; count: number }[];
  leadsBySource: { source: LeadSourceDto; count: number; won: number }[];
}

/** "Bugün" sayfası: üç küme, her biri vade sırasıyla. */
export interface TodayDto {
  overdue: TodayItemDto[];
  today: TodayItemDto[];
  upcoming: TodayItemDto[];
  /** Faz 7g: hiç ulaşılmamış sıcak lead sayısı (= /leads?hot=1&contact=never). */
  hotUncontacted: number;
}

export interface ReferenceDto extends TrackingReferenceDto {
  stages: {
    code: StageCodeDto;
    nameTr: string;
    nameEn: string;
    isTerminal: boolean;
    requiresValue: boolean;
    requiresReason: boolean;
  }[];
  lostReasons: { code: string; nameTr: string; nameEn: string }[];
  qualificationQuestions: string[];
  currencies: string[];
  undoWindowMinutes: number;
  /** Dosya eki sınırları (boyut, uzantılar, silme nedeni). */
  attachments: import("./dto.attachment").AttachmentRulesDto;
  /** Para birimi → EUR çarpanı (pano toplamları). */
  eurRates: Record<string, number>;
}

export interface CreateLeadBody {
  fullName: string;
  email?: string;
  phone?: string;
  country?: string;
  city?: string;
  company?: string;
  productInterest?: string;
  notes?: string;
  courtCount?: number | string | null;
  courtModel?: string;
  expectedCloseDate?: string | null;
  organizationId?: string | null;
  /** Yalnız admin: belirli bir satışçıya ata ya da null ile havuza bırak. */
  assignedUserId?: string | null;
  isTest?: boolean;
  /** Faz 7g: müşteri durumu (satışçı da verir); ürün ve form cevapları yalnız yönetici. */
  customerStatus?: CustomerStatusDto | null;
  products?: ProductPrefsDto;
  installSite?: InstallSiteDto | null;
  installTimeline?: InstallTimelineDto | null;
  customerProfile?: CustomerProfileDto | null;
  courtCountBand?: CourtCountBandDto | null;
  /** Kişinin yalnız kapanmış lead'i varsa (`lead.duplicate_closed`) yine de yeni lead aç. */
  confirmAfterClosed?: boolean;
}

/** `lead.duplicate` / `lead.duplicate_closed` hatasının `details` alanı (409). */
export interface LeadDuplicateDetailsDto {
  leadId: string;
  stage: StageCodeDto;
  assignedUserId: string | null;
  createdAt: string;
  /** false: lead başka satışçının; kullanıcı açamaz. */
  canOpen: boolean;
}

export interface ChangeStageBody {
  target: StageCodeDto;
  value?: { amount: number; currency: string } | null;
  lostReasonCode?: string | null;
  /** LOST için zorunlu kısa açıklama (en çok 500 karakter). */
  lostNote?: string | null;
  qualificationAnswers?: Record<string, boolean> | null;
  /** QUALIFIED için zorunlu. */
  qualificationDetails?: QualificationDetailsDto | null;
  /**
   * Aşama kapısı: lead'in hiç temas kaydı yoksa İletişim kuruldu / Nitelikli / Teklif / Kazanıldı için zorunlu
   * (`stage.contact_required`). `occurredAt` ISO; verilmezse şimdi.
   */
  contact?: { type: ActivityTypeDto; occurredAt?: string | null } | null;
}

export interface AssignBody {
  toUserId: string | null;
}

/* ---------------- Toplu işlem (2026-12-22) ---------------- */

/** Atlanan lead ve nedeni (tekli işlemin hata kodu). */
export interface BulkSkippedDto {
  leadId: string;
  code: string;
}

/** POST /bulk/stage: en çok 50 lead; yalnız ileri. Neden ve açıklama Kaybedildi'de hepsine yazılır. */
export interface BulkStageBody {
  leadIds: string[];
  target: StageCodeDto;
  lostReasonCode?: string | null;
  lostNote?: string | null;
  /** Üzerinde çalışılıyor: hepsine yazılacak müşteri durumu. */
  customerStatus?: string | null;
  /** İşlem numarası (UUID): parçalara bölünen seçimde hepsinde aynı; günlükte tek satır olur. */
  batchId?: string;
}
/** POST /bulk/status: en çok 50 lead; tekli müşteri durumu değişikliğiyle aynı aşama kuralı. null = durumu boşalt. */
export interface BulkStatusBody {
  leadIds: string[];
  status: string | null;
  /** "İlgisiz": Kaybedildi'ye geçecek lead'lerin hepsine yazılır. */
  lostReasonCode?: string | null;
  lostNote?: string | null;
  batchId?: string;
}
export interface BulkStageDoneDto {
  leadId: string;
  /** null: yalnız müşteri durumu değişti. */
  changeId: string | null;
  /** Müşteri durumu değiştiyse eskisi; "Geri al" bunu geri yollar. */
  previousStatus?: string | null;
  /** Aşama değişmediyse yazılan durum; "Geri al" bunu geri yollar. */
  status?: string | null;
}
export interface BulkStageResultDto {
  done: BulkStageDoneDto[];
  skipped: BulkSkippedDto[];
}

/** POST /bulk/undo: toplu aşama ya da müşteri durumu değişikliğinin geri alınması (10 dakika, en çok 50 lead). */
export interface BulkUndoBody {
  items: BulkStageDoneDto[];
  batchId?: string;
}

/** POST /bulk/assign: yalnız yönetici; null = ortak havuz. */
export interface BulkAssignBody {
  leadIds: string[];
  toUserId: string | null;
  batchId?: string;
}

/** /bulk/undo ve /bulk/assign yanıtı. */
export interface BulkResultDto {
  done: string[];
  skipped: BulkSkippedDto[];
}

/** Hata gövdesi: `code` arayüz çevirisi için, `message` Türkçe varsayılan, `details` alan bazlı bilgi. */
export interface ApiErrorDto {
  error: string;
  code: string;
  details?: Record<string, unknown>;
}

export type NotificationTypeDto =
  | "lead_assigned"
  | "lead_transferred"
  | "form_resubmitted"
  | "activity_due"
  | "activity_overdue"
  | "hot_untouched"
  | "hot_untouched_manager"
  | "activity_overdue_manager"
  | "lead_untouched"
  | "lead_untouched_manager"
  | "pool_lead"
  | "lead_no_reply"
  | "lead_lost_followup"
  | "vacation_pool_lead"
  | "vacation_pool_released"
  | "vacation_ended"
  | "pool_distributed"
  | "leads_assigned"
  | "leads_returned";

export interface NotificationDto {
  id: string;
  type: NotificationTypeDto;
  leadId: string | null;
  title: string;
  /** { leadName, company, country, source, isTest } + türe göre { subject, activityType, dueAt, hours, ownerId, fromUserId } */
  body: Record<string, unknown>;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationsDto {
  items: NotificationDto[];
  unreadCount: number;
}

/** Web Push: sunucuda açık mı ve tarayıcının abone olurken kullanacağı açık anahtar (gizli değildir). */
export interface PushConfigDto {
  enabled: boolean;
  publicKey: string;
}

/** Satışçı tatili (2026-12-10): GET/PUT/DELETE /vacation/me ve yöneticinin /vacations/:userId uçları. */
export interface VacationStatusDto {
  userId: string;
  active: boolean;
  /** Son gün (YYYY-MM-DD, dahil); null = kapatılana kadar. */
  endsOn: string | null;
  startedAt: string | null;
  setBy: string | null;
  /** Kişinin açık lead sayısı ("havuza bırak" kutusu). */
  openLeadCount: number;
  /** PUT yanıtında: havuza bırakılan lead sayısı. */
  released?: number;
}

/** PUT /vacation/me, PUT /vacations/:userId */
export interface VacationBody {
  /** YYYY-MM-DD; null ya da boş = kapatana kadar. */
  endsOn: string | null;
  releaseOpenLeads?: boolean;
}

/** GET /vacations: bugün tatilde olanlar (herkese; "tatilde" etiketi). */
export interface VacationListDto {
  items: { userId: string; endsOn: string | null; startedAt: string; setBy: string }[];
}

/** Telefonda sesli acil uyarı (ntfy): oturumdaki kişinin kendi kanalı. */
export interface NtfyStatusDto {
  /** Sunucuda özellik açık mı. */
  enabled: boolean;
  /** Bu kişi için açık mı. */
  active: boolean;
  /** Kanal adı (gizli; yalnız sahibine). */
  topic: string | null;
  /** Telefonda ntfy uygulamasını açıp kanala abone eden bağlantı. */
  subscribeUrl: string | null;
  /** ntfy sunucusu (ör. ntfy.sh). */
  server: string;
}

/* ---------------- Faz 7b: bölge kuralları (yalnız yönetici) ---------------- */

export interface TerritoryRuleDto {
  countryCode: string;
  assignedUserId: string;
  fallbackUserId: string | null;
}

/** GET /territories — kurallar + lead'i olup kuralı olmayan ülkeler. */
export interface TerritoriesDto {
  rules: (TerritoryRuleDto & {
    leadCount: number;
    poolCount: number;
    /** Kullanıcı pasif mi; ekip dizini okunamadıysa null. */
    assignedInactive: boolean | null;
    fallbackInactive: boolean | null;
    /** Kişi bugün tatilde mi (yeni lead havuza düşer). */
    assignedOnVacation: boolean;
    fallbackOnVacation: boolean;
  })[];
  uncovered: { countryCode: string; leadCount: number; poolCount: number }[];
}

/** PUT /territories/:cc */
export interface TerritoryBody {
  assignedUserId: string;
  fallbackUserId?: string | null;
}

/** POST /territories/apply-to-pool — `dryRun` verilmezse kuru çalıştırma. */
export interface PoolApplyBody {
  dryRun?: boolean;
}
export interface PoolApplyResultDto {
  dryRun: boolean;
  total: number;
  byUser: { userId: string; count: number }[];
}
/** POST /pool/distribute (2026-12-10): havuzdaki açık lead'ler seçilen kişilere rastgele ve eşit. */
export interface PoolDistributeBody {
  userIds: string[];
  dryRun?: boolean;
}
export interface PoolDistributeResultDto extends PoolApplyResultDto {
  /** Onay ile yazma arasında başkasının üstlendiği, atlanan lead sayısı. */
  skipped: number;
}
/** POST /territories/reassign-non-sales: satışçı olmayan sorumluların lead'leri kural sahibine; gövde `PoolApplyBody`. */
export interface NonSalesReassignResultDto extends PoolApplyResultDto {
  fromUsers: { userId: string; count: number }[];
  /** Ülkesinde uygun kural olmadığı için yerinde kalanlar (ülkesi yoksa null). */
  noRule: { countryCode: string | null; count: number }[];
}

/* ---------------- Faz 7d: kişi birleştirme ---------------- */

/** POST /persons/:id/merge — `:id` hedef (kalan) kişi, `sourceId` ona birleşen kişi. */
export interface MergePersonBody {
  sourceId: string;
}
export interface MergePersonResultDto {
  personId: string;
  movedLeads: number;
}
