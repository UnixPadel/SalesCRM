/**
 * Formdan gelen lead (2026-12-07): reklam formu, site formu, form tablosu eşitlemesi (`sheet:`) ya da platform
 * kaydıyla eşleşmiş içe aktarım (`platform_source`, `feedbackIdentity` ile aynı kural). Formdaki mesaj `notes`'ta
 * durur; bu lead'lerde notu yalnız yönetici değiştirir (`UpdateLeadFields`), arayüz düğmeleri de buna bakar.
 *
 * Bu dosya hiçbir şey içe aktarmaz: arayüz de kullanır (sunucu çekirdeği arayüz derlemesine girmesin). Kaynak
 * kümesi `AD_SOURCES` ile aynıdır; eşitliği `lostConsistency.test.ts` denetler.
 */
const FORM_SOURCES: readonly string[] = ["meta_form", "google_form", "web_form"];

export function isFormLead(lead: {
  source: string;
  platformLeadId: string | null;
  extraAnswers: Record<string, unknown>;
}): boolean {
  if (FORM_SOURCES.includes(lead.source)) return true;
  if ((lead.platformLeadId ?? "").startsWith("sheet:")) return true;
  const adopted = lead.extraAnswers["platform_source"];
  return lead.source === "import" && typeof adopted === "string" && FORM_SOURCES.includes(adopted);
}
