/**
 * Faz 7g temas kaydı sözleşmesi (iş emri §4.5). Tarayıcı da tip olarak içe aktarır; Node bağımlılığı yoktur.
 * Tek yönlü: `dto.ts`'i alır, `dto.ts` bunu almaz.
 */
import type { ActivityDto, ActivityOutcomeDto, ActivityTypeDto, LeadDto, StageCodeDto } from "./dto";

/** POST /leads/:id/contacts */
export interface LogContactBody {
  /** Tamamlanacak plan (bu lead'in açık işi). */
  activityId?: string | null;
  type: ActivityTypeDto;
  outcome: ActivityOutcomeDto;
  customerReplied?: boolean;
  /** ISO; verilmezse şimdi. */
  occurredAt?: string;
  note?: string;
  next?: { type: ActivityTypeDto; dueAt: string; subject?: string; notes?: string } | null;
  /** Çubuktaki tek dokunuşla kayıt: plan ve takip sunucu varsayılanı; durum ve aşama yok sayılır. */
  quick?: boolean;
  /** undefined = dokunma; null = "Durum girilmedi". */
  customerStatus?: string | null;
  stage?: {
    target: StageCodeDto;
    value?: { amount: number; currency: string } | null;
    lostReasonCode?: string | null;
    /** LOST için zorunlu kısa açıklama. */
    lostNote?: string | null;
  } | null;
}

export interface LogContactResultDto {
  logId: string;
  activity: ActivityDto;
  next: ActivityDto | null;
  stage: { changeId: string } | null;
  assignedTo: string | null;
  undoUntil: string;
  lead: LeadDto;
}

export type StageLineModeDto = "fixed" | "checked" | "unchecked" | "checked_if_replied";

export interface ContactDefaultsDto {
  next: { type: ActivityTypeDto; dueAt: string; subject: string } | null;
  stage: { target: StageCodeDto; mode: StageLineModeDto } | null;
}

/** GET /leads/:id/contact-form */
export interface ContactFormDto {
  lead: {
    id: string;
    fullName: string;
    currentStage: StageCodeDto;
    assignedUserId: string | null;
    customerStatus: string | null;
    /** Müşteriye özel çalışma para birimi; teklif tutarı varsayılan olarak bu birimle açılır. */
    currency?: string | null;
    createdAt: string;
    /** Müşteri henüz dönüş vermedi: sonraki adımı dönüş zinciri hatırlatır (lead temizliği, 2026-12-15). */
    replyChain: boolean;
  };
  /** Vade sırasıyla. */
  openActivities: { id: string; type: ActivityTypeDto; subject: string; dueAt: string }[];
  completableId: string | null;
  /** Kanal önceden seçiliyken tamamlanacak plan (kanal başına). */
  completableByType: Partial<Record<ActivityTypeDto, string | null>>;
  /** 5 kanal + açık "Teklif gönderimi"/"Saha ziyareti" planı varsa onun türü. */
  channels: ActivityTypeDto[];
  defaultType: ActivityTypeDto;
  defaults: Partial<Record<ActivityTypeDto, Record<ActivityOutcomeDto, ContactDefaultsDto>>>;
  canSetStatus: boolean;
  /** Havuz lead'i kaydedince satışçıya atanır (diyalog bunu söyler). */
  assignsOnSave: boolean;
  /** "Aşama" satırının ileri sütunları, pano sırasıyla; kapanmış lead'de boş (2026-12-21). */
  stageOptions: StageCodeDto[];
  now: string;
  timeZone: string;
}

export interface UndoLogContactResultDto {
  undone: true;
  stageUndone: boolean;
}

/** `DELETE /contact-logs/:logId` gövdesi (yalnız yönetici). */
export interface DeleteContactLogBody {
  reason: string;
}

export interface DeleteContactLogResultDto {
  deleted: true;
  /** Kayıtla değişen aşama geri döndü. */
  stageUndone: boolean;
  /** Kayıt aşamayı değiştirmişti ama aşama sonradan değiştiği ya da süresi geçtiği için yerinde kaldı. */
  stageKept: boolean;
}

/** PUT /leads/:id/customer-status */
export interface CustomerStatusBody {
  status: string | null;
  /**
   * Pano kuralı (2026-12-01): `true` ise olumlu durum lead'i "Üzerinde çalışılıyor"a taşır; Excel içe aktarma, "Geri al"
   * ve aşama penceresi `false` gönderir (durum orada aşama üretmez, D10). Alan hiç yoksa ekran eski sürümdür: durum
   * lead'i taşıyacaksa `status.page_outdated` döner (2026-12-03).
   */
  applyStage: boolean;
  /** Aşama kapısı: lead'in temas kaydı yoksa kanal ve ISO zaman (`stage.contact_required`). */
  contact?: { type: ActivityTypeDto; occurredAt?: string | null } | null;
  /** "İlgisiz" lead'i Kaybedildi yapar (2026-12-03): neden ve not zorunlu, eksikse hiçbir şey yazılmaz. */
  lost?: { reasonCode: string; note: string } | null;
  /** Excel içe aktarma: "İlgisiz" sabit neden ve notla, reklam sinyalsiz Kaybedildi olur. */
  fromExcel?: boolean;
}

/** PUT /leads/:id/customer-status yanıtı: lead ve durumla birlikte yapılan aşama değişikliği ("Geri al" için). */
export type CustomerStatusResultDto = LeadDto & {
  stageChange: { changeId: string; from: StageCodeDto; to: StageCodeDto } | null;
};

/** GET /activities/history */
export interface ContactHistoryItemDto {
  activity: ActivityDto;
  lead: {
    id: string;
    fullName: string;
    company: string;
    currentStage: StageCodeDto;
    assignedUserId: string | null;
  };
  next: { id: string; type: ActivityTypeDto; dueAt: string } | null;
}

export interface ContactHistoryDto {
  items: ContactHistoryItemDto[];
  /** Sonraki sayfa imleci ("<iso>|<id>"); son sayfada null. */
  nextBefore: string | null;
}
