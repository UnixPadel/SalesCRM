-- Kayıp açıklaması ve temasın sisteme girildiği gerçek saat (2026-12-01, A4 + A5).
--
-- 1) lead_stage_events.lost_note: "Kaybedildi" seçilirken yazılan kısa açıklama. Arayüzden gelen LOST geçişinde
--    zorunludur (uygulama denetler); içe aktarımlar ve eski kayıtlar NULL kalır.
-- 2) activities.recorded_at: temasın (done_at dolu aktivite) sisteme girildiği gerçek saat. Satışçının seçtiği temas
--    saati (done_at) geçmişe çekilebilir; ilk yanıt süresi raporu bu yüzden recorded_at'i kullanır. Değeri yalnız
--    trigger yazar: eklemede ya da done_at NULL'dan doluya geçerken now(); done_at NULL'a dönerse NULL; sonraki
--    düzenlemelerde (yönetici done_at'i değiştirse bile) eski değer korunur. Uygulamanın gönderdiği değer yok sayılır.
--    Mevcut satırlar en iyi tahminle doldurulur: Temas kaydet kaydının saati (contact_logs.created_at), aşama
--    kapısının yazdığı temasta satırın created_at'i, yoksa done_at.
--
-- Geri alma: DROP TRIGGER activities_recorded_at ON activities; DROP FUNCTION activities_set_recorded_at();
--   ALTER TABLE activities DROP COLUMN recorded_at; ALTER TABLE lead_stage_events DROP COLUMN lost_note;
ALTER TABLE lead_stage_events ADD COLUMN lost_note text;

ALTER TABLE activities ADD COLUMN recorded_at timestamptz;

UPDATE activities a
   SET recorded_at = COALESCE(
         (SELECT c.created_at FROM contact_logs c WHERE c.id = a.log_id),
         CASE WHEN a.created_by_change_id IS NOT NULL AND NOT a.auto_created THEN a.created_at END,
         a.done_at)
 WHERE a.done_at IS NOT NULL;

CREATE INDEX activities_recorded_idx ON activities (lead_id, recorded_at) WHERE recorded_at IS NOT NULL;

CREATE FUNCTION activities_set_recorded_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.recorded_at := CASE WHEN NEW.done_at IS NOT NULL THEN now() END;
  ELSIF NEW.done_at IS NULL THEN
    NEW.recorded_at := NULL;
  ELSIF OLD.done_at IS NULL THEN
    NEW.recorded_at := now();
  ELSE
    NEW.recorded_at := OLD.recorded_at;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER activities_recorded_at
  BEFORE INSERT OR UPDATE ON activities
  FOR EACH ROW EXECUTE FUNCTION activities_set_recorded_at();
