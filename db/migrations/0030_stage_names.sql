-- Pano revizyonu (2026-12-01, ADR-0017): aşama adları satış ekibinin diliyle. Kodlar, sıra ve kurallar değişmez;
-- yalnız görünen adlar. Arapça adlar uygulamada (`src/i18n/ar/index.ts`, AR_REF).
--
--   CONTACTED  İletişim kuruldu   → Soğuk lead (iletişim kuruldu)      / Contacted     → Cold lead (contacted)
--   QUALIFIED  Nitelikli          → Potansiyel müşteri                 / Qualified     → Potential customer
--   PROPOSAL   Teklif gönderildi  → Sıcak lead (teklif gönderildi)     / Proposal sent → Hot lead (proposal sent)
--
-- Reklam platformlarındaki olay adları (stage_mappings.platform_event_name, ör. "Nitelikli Lead") bilerek değişmez:
-- Meta ve Google tarafında tanımlıdır, değişirse optimizasyon kopar.
--
-- Geri alma:
--   UPDATE stage_definitions SET name_tr = 'İletişim kuruldu', name_en = 'Contacted' WHERE code = 'CONTACTED';
--   UPDATE stage_definitions SET name_tr = 'Nitelikli', name_en = 'Qualified' WHERE code = 'QUALIFIED';
--   UPDATE stage_definitions SET name_tr = 'Teklif gönderildi', name_en = 'Proposal sent' WHERE code = 'PROPOSAL';
UPDATE stage_definitions SET name_tr = 'Soğuk lead (iletişim kuruldu)', name_en = 'Cold lead (contacted)'
 WHERE code = 'CONTACTED';
UPDATE stage_definitions SET name_tr = 'Potansiyel müşteri', name_en = 'Potential customer'
 WHERE code = 'QUALIFIED';
UPDATE stage_definitions SET name_tr = 'Sıcak lead (teklif gönderildi)', name_en = 'Hot lead (proposal sent)'
 WHERE code = 'PROPOSAL';
