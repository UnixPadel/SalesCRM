-- Satışçı tatili (2026-12-10).
--
-- user_vacations: kullanıcının tatil kaydı. Satır varsa ve süresi dolmadıysa kişi tatildedir: bölge kuralıyla ona
-- gidecek yeni lead ortak havuza düşer, ekip bildirim alır, ilk üstlenen sahibi olur. Şirket kullanıcı tablosundaki
-- Aktif/Pasif durumuna dokunulmaz (giriş açık kalır).
-- ends_on: tatilin son günü (dahil, satış ekibinin takvimine göre); NULL = kişi (ya da yönetici) kapatana kadar.
-- set_by: tatili açan kişi (kendisi ya da yönetici).
--
-- Geri alma: DROP TABLE user_vacations;
CREATE TABLE user_vacations (
  user_id     text PRIMARY KEY,
  ends_on     date NULL,
  started_at  timestamptz NOT NULL,
  set_by      text NOT NULL,
  updated_at  timestamptz NOT NULL
);
