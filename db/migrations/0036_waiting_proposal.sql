-- Müşteri durumu "Teklif bekliyor" (2026-12-28): müşteri teklif istedi, teklif henüz gitmedi. Lead Üzerinde
-- çalışılıyor'da kalır; Lead Listesi'nde adın altında hatırlatıcı görünür. Aynı aşamanın İngilizce adı "Working on It".
--
-- Geri alma (önce bu durumdaki lead'ler başka duruma alınır): kısıt eski listeyle yeniden kurulur.
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_customer_status_check;
ALTER TABLE leads ADD CONSTRAINT leads_customer_status_check
  CHECK (customer_status IS NULL OR customer_status IN
    ('interested','not_interested','project_phase','collecting_prices','buyer_ready','waiting_proposal'));

UPDATE stage_definitions SET name_en = 'Working on It' WHERE code = 'QUALIFIED';
