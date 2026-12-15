# Yapay zeka için proje kuralları

## "Neler yeni" notu (her commit)

Satış ekibinin gördüğü ya da kullandığı bir şeyi değiştiren her commit, `src/whatsNew.ts` içindeki `WHATS_NEW` listesine
not ekler (ya da aynı günün notunu genişletir). Görünmeyen iç değişiklikler (yeniden düzenleme, test, araç) not almaz.

- **Dört dil, aynı ölçü:** her not `tr`, `en`, `ar`, `ru` dizilerini taşır; dört dilde madde sayısı ve sırası aynıdır.
- **Uzunluk:** başlık en çok 6 kelime, metin en çok 24 kelime (Türkçede ~15 hedeflenir). Kelime = boşlukla ayrılan parça.
- **Tek cümle:** madde başına tek değişiklik, metni tek cümle. Metin `/[.!?؟]\s+\S/` ile eşleşmemeli: "т. е.",
  "и т. д.", "Эл. почта" gibi noktadan sonra boşluk gelen kısaltmalar yazılmaz; yan cümleler noktalı virgülle bağlanır.
- **Kimlik ve sıra:** `id` "YYYY-MM-DD", aynı gün ikinci not "YYYY-MM-DD-2"; en yeni not listenin en üstüne gelir.
- **Kitle:** yalnız yöneticiyi ilgilendiren değişiklik `audience: "managers"` ile yazılır.
- **Dil:** satışçının anlayacağı sade dil, teknik terim yok: "ne değişti, ne yapmalıyım". Ekrandaki düğme, sekme ve aşama
  adları o dilin arayüzündeki metinle aynen yazılır (`src/i18n/ar/*`, `src/i18n/ru/*` içinden bakılır); Rusçada
  «ёлочки», Arapçada «» tırnak kullanılır.
- **Denetim:** `npx vitest run tests/whats-new.test.ts` geçmeden commit edilmez.

## Arayüz metinleri (dört dil)

Yeni ya da değişen her arayüz metni dört dilde yazılır: Türkçe ve İngilizce `src/i18n/*.ts` içindeki `[tr, en]`
ikilisine, Arapça `src/i18n/ar/*`, Rusça `src/i18n/ru/*` içindeki aynı anahtara. Yer tutucular (`{name}`, `{n}`) dört
dilde aynı kalır; sayıya göre değişen adlar ICU çoğul bloğuyla yazılır (Rusçada `one`, `few`, `many`, `other`;
hazır bloklar `src/i18n/ru/plurals.ts`). Push metinleri `src/modules/sales-pipeline/application/notificationText.ts`
ve `ntfy.ts` içinde dört dildedir ve zildeki `notif.*` anahtarlarıyla aynı cümleyi taşır.
Denetim: `npm run typecheck` ve `npx vitest run tests/i18n-parity.test.ts`.
