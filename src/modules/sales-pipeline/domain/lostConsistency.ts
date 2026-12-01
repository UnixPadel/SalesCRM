import type { ContactAggregateRow } from "./contact";
import type { Lead, StageEvent } from "./lead";
import { isLegacyImport } from "./leadOrigin";
import { reachedStage } from "./reports";

/**
 * Kayıp nedeni kontrolü (A4, 2026-12-01). Kurallar kaydı engellemez; çelişkili görünen kayıtları yöneticinin
 * listesine düşürür. Saf kod: lead'ler, aşama olayları ve temas toplamlarından türetilir.
 *
 *   no_contact                   "Niteliksiz" dışında bir neden, ama lead'de hiç tamamlanmış temas yok.
 *   price_without_proposal       "Fiyat yüksek bulundu", ama lead "Teklif gönderildi"ye hiç ulaşmamış.
 *   unqualified_after_qualified  "Niteliksiz", ama lead daha önce Nitelikli'ye geçmiş (üç soruya "evet").
 *   no_response_but_replied      "Yanıt vermiyor", ama temaslarda "Yanıt alındı" / "Anlaşıldı" ya da cevap işareti var.
 */
export const LOST_CHECK_RULES = [
  "no_contact",
  "price_without_proposal",
  "unqualified_after_qualified",
  "no_response_but_replied",
] as const;
export type LostCheckRule = (typeof LOST_CHECK_RULES)[number];

/** Müşterinin yanıt verdiğini gösteren temas sonuçları. */
const REPLY_EVIDENCE = new Set(["reply_received", "agreed"]);

export interface LostFacts {
  reasonCode: string | null;
  /** Tamamlanmış temas sayısı (içe aktarılanlar dahil: gerçekten yapılmış temastır). */
  contactCount: number;
  /** Temaslardan biri müşterinin yanıt verdiğini gösteriyor. */
  replied: boolean;
  reachedProposal: boolean;
  reachedQualified: boolean;
}

export function checkLostRecord(f: LostFacts): LostCheckRule[] {
  const out: LostCheckRule[] = [];
  const code = f.reasonCode;
  if (code && code !== "unqualified" && f.contactCount === 0) out.push("no_contact");
  if (code === "price_too_high" && !f.reachedProposal) out.push("price_without_proposal");
  if (code === "unqualified" && f.reachedQualified) out.push("unqualified_after_qualified");
  if (code === "no_response" && f.replied) out.push("no_response_but_replied");
  return out;
}

export interface LostCheckRow {
  leadId: string;
  fullName: string;
  company: string;
  /** Kaybedildi'yi işaretleyen kullanıcı; yoksa lead'in sorumlusu. */
  userId: string | null;
  lostAt: Date;
  reasonCode: string | null;
  note: string | null;
  rules: LostCheckRule[];
}

export interface LostCheckReport {
  /** Dönemde kaybedilen (eski aktarımlar hariç) lead sayısı. */
  lostTotal: number;
  /** Bunlardan en az bir kurala takılanlar. */
  flaggedTotal: number;
  counts: Record<LostCheckRule, number>;
  /** Yalnız işaretlenenler; en yeni kayıp önce. */
  rows: LostCheckRow[];
}

export interface LostCheckInput {
  leads: readonly Lead[];
  events: readonly StageEvent[];
  contacts: readonly ContactAggregateRow[];
  /** Kayıp anı süzgeci: [from, to). */
  from?: Date | null | undefined;
  to?: Date | null | undefined;
  /** Yalnız bu kullanıcının işaretlediği kayıplar. */
  userId?: string | undefined;
}

export function buildLostCheckReport(i: LostCheckInput): LostCheckReport {
  const live = new Map<string, StageEvent[]>();
  for (const e of i.events) {
    if (e.undoneAt) continue;
    live.set(e.leadId, [...(live.get(e.leadId) ?? []), e]);
  }
  const contacts = new Map<string, ContactAggregateRow[]>();
  for (const c of i.contacts) contacts.set(c.leadId, [...(contacts.get(c.leadId) ?? []), c]);

  const counts = Object.fromEntries(LOST_CHECK_RULES.map((r) => [r, 0])) as Record<LostCheckRule, number>;
  const rows: LostCheckRow[] = [];
  let lostTotal = 0;
  for (const lead of i.leads) {
    if (lead.isTest || lead.currentStage !== "LOST" || isLegacyImport(lead)) continue;
    const ev = [...(live.get(lead.id) ?? [])].sort((a, b) => a.sequence - b.sequence);
    const lost = [...ev].reverse().find((e) => e.stageCode === "LOST");
    if (!lost) continue;
    if (i.from && lost.occurredAt < i.from) continue;
    if (i.to && lost.occurredAt >= i.to) continue;
    const userId = lost.actorUserId ?? lead.assignedUserId;
    if (i.userId !== undefined && userId !== i.userId) continue;
    lostTotal++;
    const agg = contacts.get(lead.id) ?? [];
    const rules = checkLostRecord({
      reasonCode: lost.lostReasonCode,
      contactCount: agg.reduce((s, r) => s + r.n, 0),
      replied: agg.some((r) => r.customerReplied || (r.outcome !== null && REPLY_EVIDENCE.has(r.outcome))),
      reachedProposal: reachedStage("PROPOSAL", lead.currentStage, ev),
      reachedQualified: reachedStage("QUALIFIED", lead.currentStage, ev),
    });
    if (!rules.length) continue;
    for (const r of rules) counts[r]++;
    rows.push({
      leadId: lead.id,
      fullName: lead.fullName,
      company: lead.company,
      userId,
      lostAt: lost.occurredAt,
      reasonCode: lost.lostReasonCode,
      note: lost.lostNote ?? null,
      rules,
    });
  }
  rows.sort((a, b) => b.lostAt.getTime() - a.lostAt.getTime() || a.leadId.localeCompare(b.leadId));
  return { lostTotal, flaggedTotal: rows.length, counts, rows };
}
