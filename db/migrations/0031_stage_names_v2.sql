-- Pano revizyonu, son adlar (2026-12-01, ADR-0017): New lead → Contacted → Working on it → Hot lead → Won → Lost.
-- 0030'un adlarını değiştirir; 0030 düzeltilmedi, çünkü bir veritabanında uygulanmış olabilir. Kodlar, sıra ve
-- kurallar değişmez; Arapça adlar uygulamada (`src/i18n/ar/index.ts`, AR_REF).
--
--   CONTACTED  İletişim kuruldu      / Contacted
--   QUALIFIED  Üzerinde çalışılıyor  / Working on it
--   PROPOSAL   Sıcak lead            / Hot lead
--
-- Reklam platformlarındaki olay adları (ör. "Nitelikli Lead") bilerek değişmez.
--
-- Geri alma (0030 adlarına):
--   UPDATE stage_definitions SET name_tr = 'Soğuk lead (iletişim kuruldu)', name_en = 'Cold lead (contacted)'
--    WHERE code = 'CONTACTED';
--   UPDATE stage_definitions SET name_tr = 'Potansiyel müşteri', name_en = 'Potential customer' WHERE code = 'QUALIFIED';
--   UPDATE stage_definitions SET name_tr = 'Sıcak lead (teklif gönderildi)', name_en = 'Hot lead (proposal sent)'
--    WHERE code = 'PROPOSAL';
UPDATE stage_definitions SET name_tr = 'Yeni lead', name_en = 'New lead' WHERE code = 'NEW';
UPDATE stage_definitions SET name_tr = 'İletişim kuruldu', name_en = 'Contacted' WHERE code = 'CONTACTED';
UPDATE stage_definitions SET name_tr = 'Üzerinde çalışılıyor', name_en = 'Working on it' WHERE code = 'QUALIFIED';
UPDATE stage_definitions SET name_tr = 'Sıcak lead', name_en = 'Hot lead' WHERE code = 'PROPOSAL';
