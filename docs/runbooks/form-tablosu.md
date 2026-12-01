# Runbook: Form tablosunun (Google E-Tablolar) CRM'e eşitlenmesi

Meta form kampanyasının dökümü Google E-Tablolar'da tutuluyor. Sunucu bu tabloyu birkaç dakikada bir okur. Yeni
satırlar Lead listesine düşer (2026-11-11). Kod: `src/bootstrap/sheetSync.ts`.

2026-12-01'den beri birden çok sekme okunur: **Plate Padel**, **Padel Court**, **Ekim - 26**, **Kasım -26**. Sekmeler
aynı koşuda işlenir; aynı kişi iki sekmede geçse de tek lead olur.

Kişisel veri loglanmaz ve rapora yazılmaz. Raporda yalnız satır numarası, sayılar ve hata kodları bulunur.

## Kurulum

1. **Tabloyu paylaşın:** Paylaş → Genel erişim → "Bağlantıya sahip olan herkes" → Görüntüleyen. Paylaşım kapalıysa
   Google CSV yerine giriş sayfası döner. O durumda eşitleme "Form tablosu okunamadı" der ve hiçbir şey yazmaz.
2. **CSV adresi:** tablo adresindeki `/edit…#gid=<sekme>` kısmını `/export?format=csv&gid=<sekme>` yapın.
3. **`.env`** (depoya girmez):

   ```
   SHEET_SYNC_CSV_URL=Plate Padel=<adres gid=618258943>,Padel Court=<adres gid=1126418184>,Ekim - 26=<adres gid=1205233109>,Kasım -26=<adres gid=1535181373>
   SHEET_SYNC_MINUTES=5
   SHEET_SYNC_QUIET_DAYS=7
   ```

   Her adres `https://docs.google.com/spreadsheets/d/<tablo-kimliği>/export?format=csv&gid=<sekme>` biçimindedir.
   Adresler virgülle ayrılır; "Ad=" kısmı isteğe bağlıdır, ad arayüzde ve raporda görünür (adres asla). Canlıda
   değişken Clever Cloud uygulamasının ortam değişkenlerine girilir.

   Bu adres, tablodaki kişisel verilere girişsiz erişim verir. Adresi yalnız `.env`'de tutun; e-postaya, sohbete ya
   da koda yazmayın. Sunucu adresi loglamaz ve arayüze göndermez.
4. **Sunucuyu yeniden başlatın.** Eşitleme açılışta bir kez, sonra her `SHEET_SYNC_MINUTES` dakikada bir çalışır.

## İlk eşitlemeden önce

- **Yedek alın:** `server/data/pglite` klasörünü kopyalayın. Postgres'te `pg_dump` kullanın.
- **Önizleme (canlı, yazmaz):** `GET /api/sheet-sync/preview` (yönetici). Bütün sekmeler okunur; açılacak,
  eşleşecek, kapanmış lead'e bağlanacak, atlanacak satırlar ve eklenecek e-posta temaları sekme başına sayılır.
  Hiçbir şey yazılmaz. Sayılar beklenenle uyuşmadan eşitlemeyi açmayın.
- **Kuru çalıştırma** (sunucu açıkken de olur; geçici kopyada çalışır): `npm run db:import-sheet -- --dry-run`.
  Raporda şunlar görünür: yeni lead sayısı, CRM'de zaten olan kişiler, daha önce eşitlenmiş satırlar ve eklenecek
  e-posta temaları (CRM'de olan lead'lere düşenler ayrıca sayılır).

## Kurallar

| Tablo | CRM |
|---|---|
| Yeni satır (e-posta ya da telefon CRM'de hiçbir lead'de yok) | Yeni lead. Kaynak "Form tablosu · Instagram/Facebook". Ülke kuralıyla atanır ve sorumluya "yeni lead" bildirimi gider. |
| Satır `SHEET_SYNC_QUIET_DAYS` günden eski (geçmiş kayıt) | Yeni lead **bildirimsiz** açılır: zil, e-posta, push gitmez; reklam platformuna olay gitmez. Bölge ataması ve işlem günlüğü aynen çalışır. Lead'in tarihi tablodaki tarihtir, bu yüzden "dokunulmayan lead" ve "havuz" uyarıları da düşmez. |
| Kişi CRM'de var (açık ya da kapanmış lead; Excel aktarımı, Meta, site formu, elle) | **Satır eklenmez, CRM'deki lead olduğu gibi kalır**: alan, kampanya, temas ve anahtar yazılmaz (2026-12-01 kararı: "CRM'de olan kalsın, tablodan eklenmesin"). Raporda "eşleşen" sayılır. |
| Not ya da "İletişime Geçildi mi?" sütununda "mail" geçiyor (ör. "mail atildi") | Yalnız tablodan açılan lead'e, yapılmış e-posta teması yoksa bir e-posta teması eklenir: sonuç "dönüş bekleniyor", tarih tahmini (lead tarihi 09:00). Lead başına en çok bir tane. |
| Kişinin bütün lead'leri silinmiş | Satır atlanır ("silinmiş"); lead yeniden açılmaz. |
| Aynı kişi iki satırda ya da iki sekmede | Tek lead. İlk satır lead'i açar; sonraki satırlar eklenmez. |
| Form cevapları | Meta form kodları CRM kodlarına çevrilir. Tanınmayan cevap "Kaynak detayı"nda kalır. |
| Telefon | Tablo "+" işaretini düşürür; 10–15 haneli rakam dizisinin başına "+" eklenir. Okunamayan numara (ör. "######") bırakılır. |
| Ülke | Ülke sütunu (kod ya da ad); yoksa teslim yeri sütunu ("UK, Essex" → GB, Padel Court). Boşsa ya da "90" gibi bir arama koduysa telefonun ülkesi kullanılır; köken uyarısı lead'de görünür. |
| E-posta da telefon da yok | Satır atlanır ("kimliksiz"). |
| Satır silinir ya da değişir | CRM'deki lead değişmez. Eşitleme yalnız yeni kişiyi ekler. |

Eşitleme idempotenttir. Satır anahtarı e-posta, telefon ve oluşturma zamanından türetilir (sekmeden bağımsız). Aynı
satır ikinci kez lead açmaz ve ikinci e-posta teması eklemez.

**Tekrar lead kuralı:** kişi; lead'in kendi e-posta/telefonu, kişi kaydı ve birleştirilmiş kişinin hedefiyle aranır.
Telefon tam numarayla (E.164) eşleşir; son haneler benzer diye eşleşmez (ülke kodu farklı iki ayrı kişi
birleşmesin).

Meta entegrasyonu (Faz 1) açıldığında aynı kişi Meta'dan da gelirse, tablodan açılan lead Meta kaydına bağlanır
(Excel lead'leri gibi). İkinci bir lead açılmaz.

## İzleme

- **Lead listesi** (yönetici): araç çubuğunda "Form tablosu · 3 dk önce eşitlendi" ve yenile düğmesi ("Şimdi
  eşitle"). İpucu sekme başına satır ve yeni lead sayısını gösterir. Bir sekme okunamazsa "Form tablosu okunamadı"
  görünür; ipucunda "Sekme adı: neden" yazar, öteki sekmeler yine işlenir. Zamanlanmış koşu yeni kayıt getirdiyse
  liste kendiliğinden yenilenir.
- **API:** `GET /api/sheet-sync` (yönetici, izleyici) son durumu ve son raporun sayılarını (sekme başına `tabs`)
  döndürür. `POST /api/sheet-sync/run` (yönetici) eşitlemeyi hemen çalıştırır. `GET /api/sheet-sync/preview`
  (yönetici) yazmadan sayar.
- **Log:** `module: "sheet-sync"`. Değişiklik olduğunda "form tablosu eşitlendi" yazılır, hata olduğunda "form
  tablosu eşitlenemedi".

## Excel doğrulaması ile ilişkisi

Tablo, Excel satış takip dosyasından daha yeni. 2026-11-11 kuru çalıştırmasının sonuçları:

- 103 satırın 69'u CRM'de zaten olan Excel lead'leri. Bu 69 lead'in CRM'de hiç teması yoktu (Excel'de "mail
  atılmadı"); tabloda her biri için "mail atildi" yazıyor.
- 34 satır yeni lead.

Eşitlemeden sonra Özet rapor'da "Mail atılan" artar, "Hiç ulaşılmamış" azalır. `npm run db:import-excel --
<dosya.xlsx> --verify` bu farkları **A10 (form tablosu sonrası)** olarak sayar. A10 yalnız tablonun dokunduğu
lead'lerde, yalnız şu alanlarda geçerlidir: mail, hiç ulaşılmamış, kurulum zamanı, kapalı kort.

2026-12-01'den beri eşitleme CRM'de olan lead'e dokunmaz; yeni A10 farkı oluşmaz. Yukarıdaki fark, kuralın eski
hâliyle yapılan 2026-11 eşitlemesinden kalır.

## Kapatma

`.env`'den `SHEET_SYNC_CSV_URL` satırını silin ve sunucuyu yeniden başlatın. Daha önce açılmış lead'ler ve
temaslar CRM'de kalır.

## 2026-12-01 canlı durum (salt okunur kontrol)

- Canlıda eşitleme kapalıydı (`SHEET_SYNC_CSV_URL` tanımlı değil). Kasım -26'nın 142 satırı daha önce bir kez
  eşitlenmiş, Ekim - 26'nın 91 satırı Excel aktarımıyla gelmiş.
- Plate Padel'in 288 satırından 279'u, Padel Court'un 629 satırından 620'si CRM'de yoktu. İki sekmede ortak 12 kişi
  olduğu için ilk eşitleme yaklaşık 887 lead açar; hepsi 7 günden eski olduğundan bildirimsizdir. CRM'de zaten olan
  kişilerin (Plate Padel 9, Padel Court 9, Ekim - 26 ve Kasım -26'nın tamamı) lead'lerine dokunulmaz.
- Tablo 16.11'den beri değişmedi; o tarihten beri Meta lead'leri CRM'e doğrudan geliyor.
