# Mimari karar kayıtları (ADR)

Genel plan, kural 10: her mimari karar yazılıdır. Her karar tek dosyadır, numarası değişmez.

Durumlar: **Bekliyor** (karar verilmedi, seçenekler listeli) · **Kabul edildi** · **Değiştirildi** (yerine geçen ADR'yi gösterir).

| No | Başlık | Durum |
|----|--------|-------|
| [0001](0001-teknoloji-yigini.md) | Teknoloji yığını: TypeScript, Node 22, modüler monolit | Kabul edildi |
| [0002](0002-veritabani.md) | Veritabanı: Postgres | Kabul edildi |
| [0003](0003-kuyruk-ve-outbox.md) | Kuyruk ve arka plan işleri: Postgres outbox + pg-boss | Kabul edildi |
| [0004](0004-secret-deposu.md) | Secret deposu: ortam değişkenleri, kodda yalnız referans | Kabul edildi (araç hosting'e bağlı) |
| [0005](0005-hosting-ve-webhook-girisi.md) | Hosting ve webhook giriş yolu | Kabul edildi (Clever Cloud) |
| [0006](0006-asama-modeli-gecisi.md) | Mevcut 5 kolondan 6 aşamalı modele geçiş | **Bekliyor** |
| [0007](0007-kod-kalitesi-araclari.md) | Lint, format, test, mimari test, secret tarayıcı, CI | Kabul edildi |
| [0008](0008-pglite-ve-tsx.md) | Testlerde ve yerelde PGlite; sunucu çalışma zamanı tsx | Kabul edildi |
| [0009](0009-inbox-sifreleme-ve-zamanlayici.md) | Inbox payload şifreleme (AES-GCM) ve kütüphanesiz zamanlayıcı | Kabul edildi |
| [0010](0010-web-formu-kimlik-ve-aktarici.md) | Web formu kimliği (HMAC + zaman damgası) ve site tarafı aktarıcı | Kabul edildi |
| [0011](0011-giden-olay-dagiticisi.md) | Giden olay dağıtıcısı: durumlar, filtreler, toplu gönderim, onay kuralı | Kabul edildi |
| [0012](0012-google-data-manager-api.md) | Google geri bildirimi: Data Manager API kimlik doğrulama ve istek biçimi | Kabul edildi |
| [0013](0013-satis-panosu-veri-modeli.md) | Satış panosu veri modeli: Lead = fırsat, aktiviteler, kuruluşlar, altı aşama kalır | Kabul edildi |
| [0014](0014-satis-takip-excel-uyumu.md) | Satış takip (Excel) uyumu: temas kaydı, müşteri durumu, ürün tercihleri, türetilen rapor | Kabul edildi |
| [0015](0015-web-formu-cekme-modu.md) | Web sitesi formu: çekme modu (site saklar, CRM worker'ı çeker) | Kabul edildi |
| [0016](0016-dagitim-ve-gizli-bilgiler.md) | Masaüstü dağıtımı ve gizli bilgiler: kalın .exe + worker mı, merkezi sunucu + ince .exe mi | Kabul edildi (merkezi sunucu) |
| [0017](0017-pano-revizyonu.md) | Pano revizyonu: New lead → Contacted → Working on it → Hot lead → Won → Lost; müşteri durumu → pano, eskileri katlama | Kabul edildi |

Şablon:

```markdown
# ADR-NNNN: Başlık

- Durum: Bekliyor | Kabul edildi | Değiştirildi (ADR-MMMM)
- Tarih: YYYY-AA-GG
- Karar verenler: …

## Bağlam
## Karar
## Seçenekler ve neden seçilmediği
## Sonuçlar
```
