-- Telefonda sesli acil uyarı (ntfy, 2026-12-01).
--
-- ntfy_channels: kullanıcının kendi ntfy kanalı. Satır varsa özellik o kişi için açıktır; acil bildirimler (yeni lead,
-- dönüş zincirinin ilk adımları, yöneticinin 24 saat uyarısı) bu kanala da gönderilir. ntfy.sh'da kanalın şifresi
-- yoktur, adını bilen dinleyebilir: ad rastgele ve tahmin edilemezdir (uygulama üretir), yalnız sahibine gösterilir,
-- sızarsa sahibi yeniler. Mesajlarda müşteri bilgisi (ad, telefon, e-posta) yoktur.
-- lang: mesajın dili (açıldığı andaki arayüz dili).
--
-- Geri alma: DROP TABLE ntfy_channels;
CREATE TABLE ntfy_channels (
  user_id     text PRIMARY KEY,
  topic       text NOT NULL UNIQUE,
  lang        text NOT NULL DEFAULT 'tr',
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL
);
