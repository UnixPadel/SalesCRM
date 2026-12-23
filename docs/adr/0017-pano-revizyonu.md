# ADR-0017: Pano revizyonu — aşama adları, müşteri durumu → pano, ilk temas, eskileri katlama

- Durum: Kabul edildi
- Tarih: 2026-12-01
- Karar verenler: Yönetim (Elshan), 2026-12-01 (plan v2 onayı K1–K9; son adlar ve Hot lead kuralı plan v3 onayı)
- İlgili: ADR-0006 (aşama modeli), ADR-0013 (satış panosu), ADR-0014 D1 ve D10 (müşteri durumu, içe aktarma)

## Bağlam

Satış ekibi panoyu adım adım görmek istiyor: New lead (gelen), Contacted (selam verildi), Working on it (müşteri ilgi
gösterdi), Hot lead (teklif verildi), Won, Lost. Bugüne kadar:

- müşteri durumu aşamadan bilinçli olarak bağımsızdı (ADR-0014 D1); "İlgili" bir lead "Yeni lead"de bekleyebiliyordu;
- Yeni lead'e kaydedilen cevapsız temas ("mesaj attık, dönüş bekleniyor") aşamayı değiştirmiyordu, satışçı "Dönüş
  alındı mı?" sorusuna "Evet" demeliydi;
- "Nitelikli" için üç soru ("evet") ve bütçe / yer / kurulum ayrıntıları zorunluydu; buna karşın Teklif'e atlayan
  lead'lerde Nitelikli soru sorulmadan otomatik dolduruluyordu (yerel kopyada 4 Nitelikli kaydının 3'ü);
- pano bütün lead'leri sınırsız yüklüyordu: aylar önce kapanan ve içe aktarılan eski lead'ler sütunları dolduruyordu.

## Karar

1. **Aşama kodları ve kuralları aynı, adlar değişir** (migration 0030, son adlar 0031; `AR_REF`). Altı sütun:

   | Kod | İngilizce | Türkçe | Arapça |
   |---|---|---|---|
   | NEW | New lead | Yeni lead | عميل محتمل جديد |
   | CONTACTED | Contacted | İletişim kuruldu | تم التواصل |
   | QUALIFIED | Working on it | Üzerinde çalışılıyor | قيد العمل |
   | PROPOSAL | Hot lead | Sıcak lead | عميل محتمل ساخن |
   | WON | Won | Kazanıldı | تم الفوز |
   | LOST | Lost | Kaybedildi | تمت الخسارة |

   Reklam platformlarındaki olay adları ("Nitelikli Lead") ve temas sonucu "Teklif gönderildi" değişmez.
2. **Selam verdik → Contacted** (K4). Yeni lead'e kaydedilen her temas (Dönüş bekleniyor, Dönüş alındı, Takip
   edilecek; "aradık açmadı" dahil) aşamayı sabit olarak CONTACTED yapar (`stageLine`, `FIRST_TOUCH_OUTCOMES`).
   `LogContact` istemci aşama göndermese de (hızlı kayıt dahil) uygular. `contactedOnOutbound` anahtarı kalktı.
3. **Müşteri durumu → pano; ADR-0014 D1'e ek** (K3). `STATUS_STAGE_RULES`: İlgili, Proje aşamasında, Fiyat toplama,
   Alıcı – proje hazır → QUALIFIED (Working on it). **Hot lead'e yalnız teklif taşır** (plan v3 K1): "Alıcı – proje hazır"
   Working on it'te kalır, sütunun en üstünde ve vurgulu durur. Alıcı hazır da Hot lead'e taşısaydı, teklif bilgisi
   (`proposalFacts`: PROPOSAL olayı ya da teklif teması) teklifsiz lead'leri de sayardı ve Meta'ya "Teklif Gönderildi"
   teklif gitmeden giderdi. `stageForStatus` yalnız ileri gider; lead o aşamada, ilerisinde ya da kapanmışsa
   hiçbir şey olmaz; durum sonradan değişse de aşama geri gitmez. "İlgisiz" için alttaki 2026-12-03 eki geçerlidir.
   Uygulayan yollar: `SetCustomerStatus` (`applyStageRule`, yalnız arayüz
   isteğinde), `LogContact` (pencerede değişen durum; sonuç daha ileri bir aşama istiyorsa o kalır), yeni lead penceresi
   (açılıştan sonra `ChangeLeadStage`). Hepsi `ChangeLeadStage` ile: platform olayları, 10 dakikalık "Geri al", aşama
   kapısı (temas kaydı yoksa kanal ve zaman) aynen geçerli.
   *Ek (2026-12-02):* form tablosu ("mail atıldı"), Excel aktarımı/eşitlemesi ve tamamlanan iş de ilk temas sayılır.
   Kural öncesi lead'leri `scripts/fix-board-stages.ts` bir kez taşır (durumu boş olanlar; sinyalsiz, geri alınabilir).
   *Ek (2026-12-03):* arayüz `applyStage`'i her istekte açıkça gönderir (`true` / `false`). Alan yoksa ekran eski
   sürümdür: durum lead'i taşıyacaksa hiçbir şey yazılmaz, `status.page_outdated` ("Sayfayı yenileyin") döner. Sunucu
   kendiliğinden taşımaz, çünkü Excel içe aktarma aynı ucu kullanır (madde 4). Kural öncesi olumlu durumlu 38 lead aynı
   gün yönetim kararıyla, reklam sinyaliyle taşındı (34 Working on it, 4 Contacted; madde 4'e tek seferlik istisna).
   *Ek (2026-12-03, İlgisiz = Kaybedildi):* açık lead "İlgisiz" olamaz. `STATUS_STAGE_RULES.not_interested = LOST`;
   neden ("İlgilenmiyor" önseçili, migration 0033) ve not zorunludur, eksikse hiçbir şey yazılmaz (`status.lost_required`,
   `stage.reason_required`, `stage.note_required`). Kazanıldı'ya dokunulmaz. "Geri al" önceki durumu yazar; yönetici geri
   çekince durum boşalır. Tersi yapılmaz: elle Kaybedildi durumu değiştirmez; Kaybedildi'deki lead sonradan "İlgili"
   olursa yerinde kalır. Kural öncesi lead'leri `scripts/fix-not-interested.ts` bir kez taşır (tarih son iletişim günü;
   sinyalsiz, bildirimsiz, geri alınabilir).
   *Ek (2026-12-03, pano ölçütleri; yönetim kararı):* Yeni lead = hiç temas yok; İletişim kuruldu = temas var; Üzerinde
   çalışılıyor = istekli; Sıcak lead = teklif gitti; Kaybedildi = ilgisiz ya da olumsuz cevap. (a) Temas sonucu "Olumsuz"
   sabit Kaybedildi'dir, neden ve not zorunlu; cevap gelmemesi Olumsuz değil "Dönüş bekleniyor"dur. (b) Yeni lead'e
   kaydedilen her temas onu Yeni lead'den çıkarır ("Anlaşma sağlandı" + Kazanıldı seçilmedi → Contacted). (c) Temas kaydı
   olan lead Yeni lead'e dönmez (`stage.contacted_not_new`; geri al ve yönetici geri çekmesi); önce kayıt geri alınır ya
   da silinir. (d) Kaybedildi'ye geçişten 3, 7, 14, 30, 60, 90 gün sonra sorumluya hatırlatma (`lead_lost_followup`; 90 son
   adım). Kural öncesi lead'leri `scripts/fix-board-metrics.ts` bir kez taşır: lead lead incelenmiş liste, sinyalsiz,
   bildirimsiz, geri alınabilir; yalnız notta geçen temas kayda dönüşür.
   *Ek (2026-12-23, otomatik dönüş; yönetim kararı):* Kaybedildi'ye son geçişinden 1 takvim yılı geçen lead saatlik işle
   Yeni lead'e döner (`LostReturns`, `LOST_RETURN=0` kapatır). Geçmiş geri alınmaz; `system` kökenli NEW olayı eklenir ve
   lead'in yeni turu ondan başlar: geri al, geri çekme ve (c) kuralı yalnız bu tura bakar, kayıptan önce açık kalmış
   işler gizlenir. Müşteri durumu boşalır (günlükte kalır), sorumlu değişmez (aktif değilse havuz), reklam sinyali
   gitmez. Aynı müşterinin açık, kazanılmış ya da bir yıldan yeni kaybedilmiş başka lead'i varsa dönmez. Elle geri çekme
   kuralı değişmez. Raporlar şimdiki aşamaya baktığı için dönen lead kayıp sayısından düşer.
4. **İçe aktarma ve Excel eşitlemesi müşteri durumunda muaf (D10 korunur; K7).** Bayrak vermezler; durum orada aşama
   üretmez. Geriye
   dönük toplu taşıma yapılmaz. Olumlu durumlu ama geride kalan lead `status_stage_conflict` uyarısı verir; yönetici
   tek tek taşır ya da "Kontrol edildi" der. *İstisna (2026-12-03):* Excel'den gelen "İlgisiz" açık lead'i Kaybedildi yapar
   (not "Excel'de İlgisiz işaretli.", reklam kuyruğuna satır yazılmaz). Yönetici geri çekip durumu boşalttıysa ve Excel
   hâlâ İlgisiz diyorsa sonraki eşitleme lead'i yeniden Kaybedildi yapar.
5. **Working on it için üç soru ve ayrıntılar isteğe bağlı** (K5). Verilirse eski kurallarla doğrulanır (üçü
   "evet"; ayrıntılar üçü birlikte). Aşama penceresi müşteri durumunu sorar (lead'in durumu yoksa "İlgili").
6. **Pano eskileri katlar** (K2, `BOARD_FOLD`). Kazanıldı / Kaybedildi'de son 30 günde kapananlar gelir, daha eskilerin
   yalnız sayısı ("Daha eski N lead · listede aç"). Açık lead'lerin hepsi
   görünür ("Uyuyan" grubu 2026-12-02'de kullanıcı kararıyla kalktı). "Eskileri göster" (`old=1`) hepsini açar. Sütun istatistikleri açıktaki
   kartlardan hesaplanır. Lead listesi, raporlar ve Excel etkilenmez.
7. **"Sıcak" tek anlamda** (K8). Kurulumu 3 ay içinde olan lead'in etiketi "Kurulum · 3 ay", süzgeci ve bildirimleri
   "3 ayda kurulum"; "Sıcak lead / Hot lead" yalnız Teklif aşamasının adıdır. Kartta ilk üç sütunda müşteri durumu görünür (K9).

## Seçenekler ve neden seçilmediği

- **Yeni lead ile İletişim kuruldu'yu tek koda indirmek:** eski olayların taşınması, Meta eşlemesi, raporlar ve içe
  aktarma kuralları değişirdi; geri dönüşü zor. Ekip de iki adımı ayrı görmek istedi.
- **Alıcı – proje hazır ile Hot lead'e taşımak:** teklif bilgisi aşamadan ayrılmalı, Excel ile birebir tutan Özet
  rapor ve Meta'nın "Teklif Gönderildi" olayı teklifsiz lead'leri de sayardı.
- **Durumla geriye de taşımak (İlgili → İlgisiz olunca Contacted'a dönmek):** aşama geçmişi ve platform olayları ileri
  yönlüdür (ADR-0006); geri çekme yöneticinin işidir.
- **Eski lead'leri toplu taşımak:** Meta'ya toplu "Nitelikli Lead" sinyali ve UnixPadelST'ye geri alınamaz yazım.
- **Eski lead'leri panodan tamamen gizlemek:** açık işi olan lead kaybolurdu.

## Sonuçlar

- Meta'nın optimizasyon hedefi "Nitelikli Lead" artık "ilgi gösterdi" anlamına gelir; sinyal hacmi artar (K6). Canlıya
  almadan önce reklam ajansına haber verilmeli. UnixPadelST'ye yazılan müşteri sayısı da artar (Working on it ve üstü).
- `status_stage_conflict` uyarısı canlıda kural öncesi "İlgili" lead'lerde çıkar; yönetici listesi büyüyebilir.
- Dosya kanıtı (2026-12-03, `evidenceRule`) yalnız ilk iletişimde zorunludur: lead New lead'den Contacted, Working on it,
  Hot lead ya da Won'a geçerken WhatsApp ya da telefon kaydediliyorsa. Öteki her pencerede dosya isteğe bağlıdır;
  2026-11-24'ün "sonraki her aşamada zorunlu" kuralı kalktı. Kural arayüzdedir, sunucu dosya aramaz.
- Geri alma: migration 0031 ve 0030'un başındaki UPDATE'ler; kod kuralları tek sabitlerde (`STATUS_STAGE_RULES`,
  `FIRST_TOUCH_OUTCOMES`, `BOARD_FOLD`).
