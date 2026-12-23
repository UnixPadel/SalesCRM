import type { Lead, StageEvent } from "./lead";
import { tasksAfterReturn } from "./lostReturn";

/**
 * Hatırlatma zincirinin sonraki adımı (2026-12-07). Zincirler bildirim taramasında yaşar (`notificationSweeps.ts`);
 * burası aynı adımları listede ve detayda "Sonraki adım" olarak göstermek için saf hesaptır:
 *
 *   - `no_reply`: açık aşamada, sorumlusu olan, test olmayan, temas geçmişi bilinen ve henüz dönüş vermemiş lead;
 *     lead'in açılışından sayılır (sweepSource `noReplyLeads` ile aynı koşullar).
 *   - `lost`: Kaybedildi'de, sorumlusu olan, test olmayan lead; geri alınmamış son Kaybedildi geçişinden sayılır.
 *
 * Açık planlı işi olan lead'de zincir durur (sweep o lead'e adım yazmaz); sonraki adım o zaman işin kendisidir.
 */
export type FollowUpSource = "no_reply" | "lost";

export interface FollowUpChains {
  /** Dönüş zinciri eşikleri (saat). */
  noReplyHours: readonly number[];
  /** Kaybedildi zinciri eşikleri (saat). */
  lostFollowUpHours: readonly number[];
}

export interface FollowUp {
  at: Date;
  source: FollowUpSource;
  /** Adımın eşiği (saat); gün katıysa arayüz gün yazar. */
  hours: number;
}

const HOUR = 3_600_000;

/** Pozitif, tekil, artan eşikler. */
export function normalizeSteps(hours: readonly number[] | undefined): number[] {
  return [...new Set((hours ?? []).filter((h) => h > 0))].sort((a, b) => a - b);
}

/** `from`dan sayılan zincirin henüz gelmemiş ilk adımı; son adım geçtiyse ya da zincir boşsa null. */
export function nextChainStep(
  from: Date,
  hours: readonly number[] | undefined,
  now: Date,
): { at: Date; hours: number } | null {
  for (const h of normalizeSteps(hours)) {
    const at = new Date(from.getTime() + h * HOUR);
    if (at.getTime() > now.getTime()) return { at, hours: h };
  }
  return null;
}

/** Geri alınmamış son Kaybedildi geçişi. */
export function lostAtOf(leadId: string, events: readonly StageEvent[]): Date | null {
  let at: Date | null = null;
  for (const e of events) {
    if (e.leadId !== leadId || e.stageCode !== "LOST" || e.undoneAt) continue;
    if (!at || e.occurredAt.getTime() > at.getTime()) at = e.occurredAt;
  }
  return at;
}

/**
 * Sonraki adımı belirleyen açık işler: Kaybedildi'de yalnız Kaybedildi'den sonra planlananlar (kaybedilmeden önce
 * açık kalmış eski işler yeniden iletişimi temsil etmez; sweepSource `TASK_LEAD` ile aynı). Diğer aşamalarda hepsi;
 * Kaybedildi'den otomatik dönen lead'de yine yalnız Kaybedildi'den sonra planlananlar (`tasksAfterReturn`).
 */
export function activeTasks<T extends { createdAt: Date }>(
  lead: Pick<Lead, "id" | "currentStage">,
  activities: readonly T[],
  events: readonly StageEvent[],
): readonly T[] {
  if (lead.currentStage !== "LOST") return tasksAfterReturn(activities, events);
  const lostAt = lostAtOf(lead.id, events);
  return lostAt ? activities.filter((a) => a.createdAt.getTime() >= lostAt.getTime()) : activities;
}

/**
 * Lead'in zincirdeki sonraki hatırlatması; zincir uygulanmıyorsa ya da bittiyse null. `replied`: lead dönüş verdi
 * (`ContactSummary.replied`). Açık planlı iş burada dikkate alınmaz; onu çağıran özet yapar.
 */
export function followUpOf(
  lead: Pick<Lead, "id" | "currentStage" | "assignedUserId" | "isTest" | "contactHistoryUnknown" | "createdAt">,
  events: readonly StageEvent[],
  replied: boolean,
  chains: FollowUpChains | null | undefined,
  now: Date,
): FollowUp | null {
  if (!chains || !lead.assignedUserId || lead.isTest) return null;
  if (lead.currentStage === "WON") return null;
  if (lead.currentStage === "LOST") {
    const lostAt = lostAtOf(lead.id, events);
    const step = lostAt && nextChainStep(lostAt, chains.lostFollowUpHours, now);
    return step ? { ...step, source: "lost" } : null;
  }
  if (lead.contactHistoryUnknown || replied) return null;
  const step = nextChainStep(lead.createdAt, chains.noReplyHours, now);
  return step ? { ...step, source: "no_reply" } : null;
}

/**
 * Lead temizliği (2026-12-15): müşteri henüz dönüş vermediyse sonraki adımı dönüş zinciri hatırlatır; temas
 * kaydında tarihli iş istenmez. Temas geçmişi bilinmeyen eski lead'de zincir yoktur (`followUpOf` ile aynı koşul).
 */
export const replyChainCovers = (lead: Pick<Lead, "contactHistoryUnknown">, replied: boolean): boolean =>
  !lead.contactHistoryUnknown && !replied;
