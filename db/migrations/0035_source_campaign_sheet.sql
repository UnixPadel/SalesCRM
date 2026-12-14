-- Lead kaynağı "Kampanya form verisi Exceli" (2026-12-14): "UNIXPADEL Form Kampanyası Verisi" Excel'inden toplu aktarılan
-- geçmiş form lead'leri ayrı bir kaynakla görünür ve süzülür (`campaign_sheet`). Davranışı `import` gibidir: platform
-- kimliği istenmez, reklam platformuna olay gitmez, eski kayıt sayılır (`isLegacyImport`).
--
-- Geri alma (önce bu kaynaktaki lead'ler başka kaynağa alınır): kısıt eski listeyle yeniden kurulur.
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_source_check;
ALTER TABLE leads ADD CONSTRAINT leads_source_check
  CHECK (source IN ('meta_form','google_form','web_form','manual','import','campaign_sheet'));
