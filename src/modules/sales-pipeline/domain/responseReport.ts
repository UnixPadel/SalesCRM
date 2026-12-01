import type { Lead } from "./lead";
import { round2 } from "./numbers";

/**
 * İlk yanıt süresi (A5, 2026-12-01). Süre = lead'in ilk tamamlanmış temasının sisteme girildiği gerçek saat
 * (`activities.recorded_at`, trigger yazar) − lead oluşturma anı. Satışçının seçtiği temas saati (`done_at`) geçmişe
 * çekilebildiği için kullanılmaz. Takvim saati; mesai saati hesabı yok. Saf kod: süzme (dönem, kaynak, eski aktarım)
 * uygulama katmanında yapılır.
 */
export const RESPONSE_TARGET_HOURS = 24;
const HOUR_MS = 3_600_000;

export interface FirstContactRow {
  leadId: string;
  /** İlk tamamlanmış temasın sisteme girildiği an. */
  recordedAt: Date;
}

export interface ResponseRow {
  /** null = ortak havuz. */
  ownerId: string | null;
  leads: number;
  /** En az bir temas girilmiş lead. */
  responded: number;
  /** Henüz hiç temas girilmemiş lead. */
  waiting: number;
  /** Dönülen lead'lerde ortalama / ortanca süre (saat, 2 ondalık); dönülen yoksa null. */
  avgHours: number | null;
  medianHours: number | null;
  /** 24 saat içinde dönülen lead. */
  within24: number;
  /** Oranın paydası: 24 saati dolmuş lead'ler + 24 saat dolmadan dönülenler. */
  eligible24: number;
  /** within24 / eligible24; payda 0 ise null. */
  rate24: number | null;
}

export interface ResponseReport {
  rows: ResponseRow[];
  total: ResponseRow;
}

export interface ResponseReportInput {
  /** Raporun kapsadığı lead'ler (zaten süzülmüş). */
  leads: readonly Lead[];
  firstContacts: readonly FirstContactRow[];
  now: Date;
  /** Önce gösterilecek satış kullanıcıları (lead'i olmasa da satırı çıkar); null = yalnız lead'i olanlar. */
  teamIds: readonly string[] | null;
}

function median(sorted: readonly number[]): number | null {
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function rowOf(ownerId: string | null, leads: readonly Lead[], first: Map<string, Date>, now: Date): ResponseRow {
  const hours: number[] = [];
  let within24 = 0;
  let eligible24 = 0;
  const target = RESPONSE_TARGET_HOURS * HOUR_MS;
  for (const l of leads) {
    const at = first.get(l.id);
    const ms = at ? Math.max(0, at.getTime() - l.createdAt.getTime()) : null;
    if (ms !== null) hours.push(ms / HOUR_MS);
    const fast = ms !== null && ms <= target;
    if (fast) within24++;
    if (fast || now.getTime() - l.createdAt.getTime() >= target) eligible24++;
  }
  hours.sort((a, b) => a - b);
  const avg = hours.length ? hours.reduce((s, h) => s + h, 0) / hours.length : null;
  const med = median(hours);
  return {
    ownerId,
    leads: leads.length,
    responded: hours.length,
    waiting: leads.length - hours.length,
    avgHours: avg === null ? null : round2(avg),
    medianHours: med === null ? null : round2(med),
    within24,
    eligible24,
    rate24: eligible24 ? round2(within24 / eligible24) : null,
  };
}

export function buildResponseReport(i: ResponseReportInput): ResponseReport {
  const leads = i.leads.filter((l) => !l.isTest);
  const first = new Map<string, Date>();
  for (const c of i.firstContacts) {
    const prev = first.get(c.leadId);
    if (!prev || c.recordedAt < prev) first.set(c.leadId, c.recordedAt);
  }
  const by = new Map<string | null, Lead[]>();
  for (const l of leads) by.set(l.assignedUserId, [...(by.get(l.assignedUserId) ?? []), l]);
  const team = i.teamIds ?? [];
  const others = [...by.keys()]
    .filter((k): k is string => k !== null && !team.includes(k))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const ownerIds: (string | null)[] = [...new Set(team), ...others];
  if (by.has(null)) ownerIds.push(null);
  return {
    rows: ownerIds.map((id) => rowOf(id, by.get(id) ?? [], first, i.now)),
    total: rowOf(null, leads, first, i.now),
  };
}
