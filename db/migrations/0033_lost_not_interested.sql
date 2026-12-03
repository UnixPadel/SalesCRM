-- Kayıp nedeni "İlgilenmiyor" (2026-12-03, ADR-0017): müşteri durumu "İlgisiz" lead'i Kaybedildi'ye taşır, pencerede bu
-- neden seçili gelir. Arapça adı uygulamada (`src/i18n/ar/index.ts`, AR_REF).
--
-- Geri alma (nedeni kullanan olay varsa yalnız gizlenir): UPDATE lost_reasons SET is_active = false WHERE code = 'not_interested';
INSERT INTO lost_reasons (code, name_tr, name_en, sort_order) VALUES
  ('not_interested', 'İlgilenmiyor', 'Not interested', 8)
ON CONFLICT (code) DO NOTHING;
