-- Görsel eklerin küçük kopyası (2026-12-03): listede 40 piksellik önizleme için dosyanın tamamı okunmasın.
-- JPEG, base64 metin (en çok 30 KB, kural domain'de). Eski eklerde ve görsel olmayanlarda NULL; silinince boşaltılır.
ALTER TABLE lead_attachments ADD COLUMN thumb_base64 text;
