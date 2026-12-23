/** Toplu işlem metinleri (2026-12-22); `dict.ts` sözlüğe yayar. */
export const BULK_DICT = {
  "bulk.bar": ["Toplu işlem", "Bulk actions"],
  "bulk.tag": ["Toplu işlem", "Bulk action"],
  "bulk.selectAll": ["Tümünü seç", "Select all"],
  "bulk.selectLead": ["Seç: {name}", "Select: {name}"],
  "bulk.selectPage": ["Bu sayfadakileri seç", "Select this page"],
  "bulk.selectFiltered": [
    "Süzülen {n} lead'in tamamını seç",
    "Select all {n, plural, one {# filtered lead} other {# filtered leads}}",
  ],
  "bulk.count": ["{n} lead seçildi", "{n, plural, one {# lead} other {# leads}} selected"],
  "bulk.lost": ["Kaybedildi'ye al", "Move to Lost"],
  "bulk.stage": ["Aşama değiştir", "Change stage"],
  "bulk.status": ["Müşteri durumu ver", "Set customer status"],
  "bulk.assign": ["Sorumlu değiştir", "Change owner"],
  "bulk.clear": ["Seçimi temizle", "Clear selection"],
  "bulk.target": ["Yeni aşama", "New stage"],
  "bulk.assignTo": ["Yeni sorumlu", "New owner"],
  "bulk.will": ["{n} lead değişecek", "{n, plural, one {# lead} other {# leads}} will change"],
  "bulk.nothing": [
    "Seçilen lead'lerin hiçbiri bu işleme uygun değil",
    "None of the selected leads can be changed this way",
  ],
  "bulk.willSkipClosed": [
    "Kapanmış {n} lead atlanacak",
    "{n, plural, one {# closed lead} other {# closed leads}} will be skipped",
  ],
  "bulk.willSkipAhead": [
    "Zaten bu aşamada ya da daha ileride olan {n} lead atlanacak",
    "{n, plural, one {# lead} other {# leads}} already in this stage or further will be skipped",
  ],
  "bulk.willMove": [
    "{n} lead «{stage}» aşamasına geçecek",
    "{n, plural, one {# lead} other {# leads}} will move to “{stage}”",
  ],
  "bulk.willSkipSameStatus": [
    "Müşteri durumu zaten bu olan {n} lead atlanacak",
    "{n, plural, one {# lead} other {# leads}} already with this customer status will be skipped",
  ],
  "bulk.willSkipSame": [
    "Sorumlusu zaten aynı olan {n} lead atlanacak",
    "{n, plural, one {# lead} other {# leads}} already with this owner will be skipped",
  ],
  "bulk.willClaim": [
    "Ortak havuzdaki {n} lead size geçecek",
    "{n, plural, one {# lead} other {# leads}} from the shared pool will become yours",
  ],
  "bulk.willSkipNoContact": [
    "İletişim kaydı olmayan {n} lead atlanacak; önce onların iletişimini kaydedin",
    "{n, plural, one {# lead} other {# leads}} with no contact entry will be skipped; log a contact for them first",
  ],
  "bulk.lostHint": [
    "Seçtiğiniz neden ve yazdığınız açıklama bu lead'lerin hepsine yazılır.",
    "The reason and explanation are saved on all of these leads.",
  ],
  "bulk.noAmount": [
    "Toplu işlemde teklif tutarı sorulmaz; tutar girecekseniz lead'i tek başına taşıyın.",
    "Bulk changes do not ask for a quote amount; to enter one, move the lead on its own.",
  ],
  "bulk.running": ["İşleniyor: {done} / {total}", "Processing: {done} / {total}"],
  "bulk.result": ["Toplu işlem sonucu", "Bulk action result"],
  "bulk.done.stage": [
    "{n} lead'in aşaması değişti: {stage}",
    "{n, plural, one {# lead} other {# leads}} moved to {stage}",
  ],
  "bulk.done.status": [
    "{n} lead'in müşteri durumu değişti: {status}",
    "Customer status of {n, plural, one {# lead} other {# leads}} changed to {status}",
  ],
  "bulk.done.assign": [
    "{n} lead'in sorumlusu değişti: {name}",
    "{n, plural, one {# lead} other {# leads}} assigned to {name}",
  ],
  "bulk.done.pool": [
    "{n} lead ortak havuza bırakıldı",
    "{n, plural, one {# lead} other {# leads}} released to the shared pool",
  ],
  "bulk.done.none": ["Hiçbir lead değişmedi", "No leads were changed"],
  "bulk.skipped": ["{n} lead atlandı", "{n, plural, one {# lead} other {# leads}} skipped"],
  "bulk.more": ["ve {n} lead daha", "and {n, plural, one {# more lead} other {# more leads}}"],
  "bulk.undoHint": [
    "Yanlışlık varsa 10 dakika içinde «Geri al» ile eski hâline döndürebilirsiniz.",
    "If something is wrong, you can restore the leads with “Undo” within 10 minutes.",
  ],
  "bulk.undone": [
    "{n} lead eski hâline döndü",
    "{n, plural, one {# lead} other {# leads}} restored to the previous state",
  ],
  "bulk.undoSkipped": ["{n} lead geri alınamadı", "{n, plural, one {# lead} other {# leads}} could not be undone"],
  "bulk.broken": [
    "İşlem yarıda kaldı: {n} lead için sonuç alınamadı. Listeyi denetleyip yeniden deneyin.",
    "The action stopped halfway: no result for {n, plural, one {# lead} other {# leads}}. Check the list and try again.",
  ],
  // Atlanma nedenleri: toplu işlemde kısa biçim; burada olmayan nedenlerde tekli işlemin `err.*` metni yazılır.
  "bulk.why.stage.contact_required": ["Önce iletişimi kaydedin", "Log a contact first"],
  "bulk.why.stage.terminal": ["Zaten kapanmış", "Already closed"],
  "bulk.why.stage.backward": ["Daha ileri bir aşamada", "Already in a later stage"],
  "bulk.why.stage.same": ["Zaten bu aşamada", "Already in this stage"],
  "bulk.why.lead.forbidden": ["Başka bir satışçının lead'i", "Belongs to another rep"],
  "bulk.why.bulk.same_owner": ["Sorumlusu zaten aynı", "Already with this owner"],
  "bulk.why.bulk.same_status": ["Müşteri durumu zaten bu", "Already has this customer status"],
  "bulk.why.bulk.status_stale": [
    "Müşteri durumu sonradan yeniden değişti",
    "The customer status changed again afterwards",
  ],
  "bulk.why.undo.stale": ["Aşaması sonradan yeniden değişti", "The stage changed again afterwards"],
  "err.bulk.target": ["Bu aşamaya toplu taşıma yapılmaz.", "Leads cannot be moved to this stage in bulk."],
  "err.bulk.empty": ["En az bir lead seçin.", "Select at least one lead."],
  "err.bulk.too_many": ["Tek seferde bu kadar çok lead değiştirilemez.", "That is too many leads to change at once."],
  "err.bulk.same_owner": ["Lead'in sorumlusu zaten bu kişi.", "This person already owns the lead."],
  "err.bulk.status_stale": [
    "Müşteri durumu sonradan yeniden değişti; geri alınmadı.",
    "The customer status changed again afterwards; it was not undone.",
  ],
  "err.bulk.owner_required": ["Lead'lerin verileceği kişiyi seçin.", "Choose who the leads should go to."],
} as const satisfies Record<string, readonly [string, string]>;
