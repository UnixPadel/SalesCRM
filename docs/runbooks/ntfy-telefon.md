# Telefonda sesli acil uyarı (ntfy)

CRM'in acil bildirimleri telefonunuzda **ntfy** uygulamasıyla sesli çalar. Android'de telefon sessizdeyken ya da
Rahatsız Etmeyin açıkken de çalacak şekilde ayarlanabilir. Uygulama ücretsizdir.

**Hangi bildirimler gelir:** size yeni bir lead atandığında, lead'e 2 ve 4 saat içinde dönmediğinizde (dönüş
zinciri), Kaybedildi'ye taşıdığınız lead için 3, 7, 14, 30, 60 ve 90 gün sonra ve yöneticiyseniz bir lead'e 24 saat hiç temas edilmediğinde. Diğer bildirimler yalnız CRM'deki zile düşer.

**Gizlilik:** mesajlarda müşterinin adı, telefonu ya da e-postası yoktur; yalnız "bir lead bekliyor" gibi kısa bir
cümle ve CRM bağlantısı vardır. Bağlantıyı açmak için CRM'e giriş yapmanız gerekir.

**Önemli:** ntfy ek bir kanaldır. Bildirimlerin asıl yeri CRM'deki zildir; ntfy bir bildirimi geciktirirse ya da
kaçırırsa zilde yine görünür.

---

## Android (5 dakika)

1. **Uygulamayı kurun.** Play Store'da "ntfy" aratın, yayıncısı **Philipp Heckel** olan uygulamayı kurun ve bir kez
   açın. Bildirim izni sorarsa **İzin ver** deyin.
2. **CRM'de açın.** Telefonda CRM'e girin, sağ üstteki **zil** simgesine dokunun. En alttaki **Telefonda sesli acil
   uyarı (ntfy)** satırında **Aç**'a dokunun.
3. **Abone olun.** **ntfy'da abone ol** düğmesine dokunun. ntfy açılır ve kanalı ekler.
   - Abone olma penceresinde **Anında teslim** (Instant delivery) seçeneği varsa işaretleyin.
   - Düğme ntfy'ı açmazsa: CRM'de **Kopyala**'ya dokunun; ntfy'da **+** düğmesine basın, kanal adını yapıştırın,
     sunucuyu **ntfy.sh** bırakın, **Abone ol** deyin.
4. **Deneyin.** CRM'de **Deneme gönder**'e dokunun; birkaç saniye içinde bildirim gelmeli.
5. **Sesi ve Rahatsız Etmeyin'i ayarlayın.** Ayarlar > Uygulamalar > ntfy > Bildirimler. 4. adımdaki deneme
   bildiriminden sonra burada öncelik kanalları görünür. **Max priority** (en yüksek öncelik) kanalına girin:
   - **Ses:** yüksek, dikkat çeken bir zil sesi seçin.
   - **Rahatsız Etmeyin'i geçersiz kıl:** açın.
   - **Açılır pencere / ekranda göster:** açın.
6. **Pil kısıtlamasını kaldırın.** Ayarlar > Uygulamalar > ntfy > Pil > **Kısıtlanmamış**.
   - Xiaomi: ayrıca **Otomatik başlatma**'yı açın.
   - Huawei: Ayarlar > Pil > Uygulama başlatma'da ntfy'ı **elle yönet**'e alın, üç seçeneği de açın.
7. **Asıl deneme.** Telefonu sessize alın, Rahatsız Etmeyin'i açın, ekranı kilitleyin. Bilgisayardan CRM'e girip
   **Deneme gönder**'e basın. Telefon sesli çalmalı.

## iPhone

iPhone'da ntfy bildirimi sesli gelir; ancak **zil düğmesi sessizdeyken çalmaz** (Apple buna ücretsiz uygulamalarda
izin vermiyor).

1. App Store'dan **ntfy**'ı kurun, açın, bildirim iznini verin.
2. Android'deki 2–4. adımları aynen uygulayın.
3. Ayarlar > Odak > Rahatsız Etmeyin > **İzin Verilen Bildirimler** > Uygulamalar'a **ntfy**'ı ekleyin.
4. Zil düğmesinin sessizde olmadığından emin olun ve **Deneme gönder** ile deneyin.

## Sık sorulanlar

- **Başkasının bildirimleri bana gelir mi?** Hayır. Herkesin kendi rastgele kanal adı vardır; CRM her bildirimi
  yalnız sahibinin kanalına yollar.
- **Kanal adım başkasına geçerse ya da telefonum kaybolursa?** Zildeki bölümde **Yeni kanal adı**'na dokunun. Eski
  kanala artık hiçbir şey gitmez; yeni telefonda 3. adımı tekrarlayın.
- **Telefon değiştirdim.** Yeni telefonda 1, 3, 5 ve 6. adımları yapın; CRM'de bir şey değiştirmeniz gerekmez.
- **Artık istemiyorum.** Zildeki bölümde **Kapat**'a dokunun, ntfy'ı silebilirsiniz.
- **Gece de çalar mı?** Sunucuda sessiz saatler tanımlıysa zamanlı hatırlatmalar o saatlerde telefona gönderilmez;
  zile yine düşer.

---

## Yönetici / sunucu notları

- Ayarlar (`.env.example`): `NTFY_ENABLED=0` kapatır; `NTFY_BASE_URL` (varsayılan `https://ntfy.sh`);
  `NTFY_TOKEN` (yalnız kendi ntfy sunucunuzda erişim kısıtlıysa, secret); `NTFY_DAILY_LIMIT` (varsayılan 200).
- Dokununca lead'in açılması için `PUBLIC_BASE_URL` tanımlı olmalı; yoksa bildirimde bağlantı olmaz.
- ntfy.sh ücretsiz kullanımı sunucu adresi başına günde 250 mesajla sınırlıdır. `NTFY_DAILY_LIMIT` bunun altında
  kalır; dolunca o gün ntfy gönderimi durur ve logda "ntfy günlük sınırı doldu" görünür (zil ve tarayıcı bildirimi
  sürer). Sayaç süreç belleğindedir; sunucu yeniden başlarsa sıfırlanır.
- ntfy.sh şartları ntfy'ı tek uyarı kanalı olarak kullanmayı yasaklar ve teslim garantisi vermez. Bizde zil asıl
  kayıttır, tarayıcı bildirimi sürer; ntfy ikinci kanaldır.
- ntfy.sh'da kanal adının şifresi yoktur. Ad `unx-` + 20 rastgele karakterdir, yalnız sahibine gösterilir ve loglara
  yazılmaz. Daha sıkı erişim gerekirse kendi ntfy sunucunuzu kurup `NTFY_BASE_URL` ve `NTFY_TOKEN` verin.
- Pasif kullanıcıların kanalına gönderilmez. Kanallar `ntfy_channels` tablosundadır (migration 0029).
