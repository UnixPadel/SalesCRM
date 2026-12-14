import type { Lead } from "./lead";

/**
 * Eski kayıt aktarımıyla gelen lead (A5, 2026-12-01): Excel ana/kişisel listeleri, MySQL, eski JSON taşıma ve eski
 * web sitesi kayıtları. Bunların oluşturma tarihi ve temas geçmişi sistemde yaşanmadığı için ilk yanıt süresi ve kayıp
 * kontrolü raporlarına girmez. Form tablosu eşitlemesi (`sheet:`) canlı kaynaktır, sayılır (`sweepSource.ts`
 * `LIVE_SOURCE` ile aynı ayrım). `excel_no` tek başına ölçüt değildir: Excel zenginleştirmesi onu canlı lead'e de yazar.
 */
export function isLegacyImport(lead: Pick<Lead, "source" | "platformLeadId" | "extraAnswers">): boolean {
  if (lead.extraAnswers["import_source"] === "wp-legacy") return true;
  // Kampanya form verisi Exceli (2026-12-14): geçmiş tarihli toplu aktarım, sistemde yaşanmadı.
  if (lead.source === "campaign_sheet") return true;
  return lead.source === "import" && !(lead.platformLeadId ?? "").startsWith("sheet:");
}
