/**
 * Lead temizliği metinleri (2026-12-15): Lead listesi “Temizlik grubu” sütunu ve Raporlar → “Lead temizliği”.
 * Aşama ve neden adları sistemdekiyle birebir yazılır (“Yeni lead”, “İletişim kuruldu”, “Kaybedildi”,
 * “Yanıt vermiyor”); “Sonraya bırak” hem grup adında hem kayıt penceresindeki düğmede aynı kalır.
 */
export const CLEANUP_DICT = {
  "reports.tab.cleanup": ["Lead temizliği", "Lead cleanup"],
  "list.col.cleanup": ["Temizlik grubu", "Cleanup group"],
  "cleanup.title": ["Lead temizliği", "Lead cleanup"],
  "cleanup.closed": ["Kapandı", "Closed"],
  "cleanup.seg.new": ["Yeni lead", "New lead"],
  "cleanup.seg.no_next_step": ["Sonraki adımı yok", "No next step"],
  "cleanup.seg.unreached": ["Hiç ulaşılamadı", "Never reached"],
  "cleanup.seg.hot": ["3 ay içinde kurulum", "Installing within 3 months"],
  "cleanup.seg.stale": ["60 günden uzun temas yok", "No contact for 60+ days"],
  "cleanup.seg.parked": ["Sonraya bırakıldı", "Follow up later"],
  "cleanup.seg.on_track": ["Yolunda", "On track"],
  "cleanup.do.new": [
    "En eskiden başlayın. Bütçeyi, kararı kimin verdiğini, ihtiyacı ve zamanı sorun. Temas kaydedince lead “İletişim kuruldu” olur; tarihli bir sonraki adım girin. Uygun değilse “Kaybedildi” seçip nedenini yazın.",
    "Start with the oldest. Ask about budget, who decides, need and timing. Logging the contact moves the lead to “Contacted”; add a dated next step. If it is not a fit, choose “Lost” and give the reason.",
  ],
  "cleanup.do.no_next_step": [
    "İşe bunlardan başlayın. Müşteri hâlâ ilgiliyse tarihli bir sonraki adım girin. İlgili değilse “Kaybedildi” seçip nedenini yazın.",
    "Work on these first. If the customer is still interested, add a dated next step. If not, choose “Lost” and give the reason.",
  ],
  "cleanup.do.unreached": [
    "Müşteri hiç cevap vermedi; hatırlatmalar kendiliğinden gelir. İki farklı kanaldan deneyin, örneğin telefon ve WhatsApp. Yine cevap yoksa “Kaybedildi” ve “Yanıt vermiyor” seçin ya da 30–60 gün sonraya bırakın.",
    "The customer has never replied; reminders come automatically. Try two different channels, for example phone and WhatsApp. If there is still no reply, choose “Lost” with “No response”, or set a follow-up 30–60 days later.",
  ],
  "cleanup.do.hot": [
    "Önümüzdeki 3 ay içinde kurulum yapacak müşteriler; en değerli grup. Sunum yapın, görüşün, itirazları ve koşulları netleştirin. 21 gün içinde karar alın.",
    "Customers installing in the next 3 months; the most valuable group. Present, meet, settle objections and terms. Get a decision within 21 days.",
  ],
  "cleanup.do.stale": [
    "60 günden uzun süredir temas yok. Bir sebeple bir kez ulaşın, örneğin yeni bir tesis ya da fiyat güncellemesi. Cevap yoksa sonraya bırakın ya da “Kaybedildi” seçin.",
    "No contact for more than 60 days. Reach out once with a reason, for example a new venue or a price update. If there is no reply, set a later follow-up or choose “Lost”.",
  ],
  "cleanup.do.parked": [
    "Sonraki adımın tarihi 30 günden daha ileride. O gün geldiğinde lead “Bugün” sayfasına kendiliğinden düşer. Şimdilik bir şey yapmayın.",
    "The next step is more than 30 days away. On that date the lead appears on the “Today” page by itself. Nothing to do for now.",
  ],
  "cleanup.do.on_track": [
    "Yakın zamanda temas edildi ve sonraki adım belli. Bir şey yapmanıza gerek yok.",
    "Contacted recently and the next step is set. Nothing to do.",
  ],
  "cleanup.ageDays": ["{n} gün önce geldi", "Came in {n, plural, one {# day} other {# days}} ago"],
  "cleanup.sinceContact": [
    "Son temastan bu yana {n} gün geçti",
    "{n, plural, one {# day} other {# days}} since the last contact",
  ],
  "cleanup.channels": [
    "{n} farklı kanal denendi",
    "{n, plural, one {# channel tried} other {# different channels tried}}",
  ],
  "cleanup.closeSuggested": ["kapatılabilir", "can be closed"],
  "cleanup.intro": [
    "Her açık lead tek bir gruptadır. Gruplar iş sırasına göre dizildi: en üstteki önce.",
    "Each open lead is in exactly one group. Groups are listed in the order to work on them, top first.",
  ],
  "cleanup.introRep": [
    "Burada sizin lead'leriniz ve ortak havuzdakiler var. Her açık lead tek bir gruptadır. Gruplar iş sırasına göre dizildi: en üstteki önce.",
    "This shows your leads and the shared pool. Each open lead is in exactly one group. Groups are listed in the order to work on them, top first.",
  ],
  "cleanup.loadError": [
    "Lead temizliği verileri yüklenemedi. Sayfayı yenileyip tekrar deneyin.",
    "The lead cleanup data could not be loaded. Refresh the page and try again.",
  ],
  "cleanup.empty": ["Açık lead yok; temizlenecek bir şey kalmadı.", "No open leads; nothing left to clean up."],
  "cleanup.goals": ["Hedefler", "Goals"],
  "cleanup.target0": ["Hedef: 0", "Target: 0"],
  "cleanup.withoutNext": ["Sonraki adımı olmayan açık lead", "Open leads with no next step"],
  "cleanup.closeReady": ["Kapatılabilir", "Can be closed"],
  "cleanup.closeReadyHint": [
    "Hiç cevap yok ve en az 2 farklı kanal denendi",
    "Never replied, and at least 2 different channels tried",
  ],
  "cleanup.todayDone": ["Bugün işlenen", "Worked on today"],
  "cleanup.openTotal": ["Toplam {n} açık lead", "{n, plural, one {# open lead} other {# open leads}} in total"],
  "cleanup.groups": ["Yapılacak iş", "What to do"],
  "cleanup.byOwner": ["Sorumluya göre", "By owner"],
  "cleanup.dailyHint": [
    "Günlük hedef: “Yeni lead”, “Sonraki adımı yok” ve “Hiç ulaşılamadı” gruplarının toplamı, {days} iş gününe bölünür. Bugün: bugün temas kaydedilen ya da kapatılan lead sayısı.",
    "Daily target: the “New lead”, “No next step” and “Never reached” groups added together, divided over {days} working days. Today: leads contacted or closed today.",
  ],
  "cleanup.col.open": ["Açık", "Open"],
  "cleanup.col.daily": ["Günlük hedef", "Daily target"],
  "cleanup.col.today": ["Bugün", "Today"],
  "cleanup.col.total": ["Toplam", "Total"],
  "cleanup.rule": [
    "Amaç: “Yeni lead” ve “Sonraki adımı yok” grupları sıfıra insin. Açık her lead'in tarihli bir sonraki adımı, kapanan her lead'in bir nedeni olsun.",
    "The aim: bring “New lead” and “No next step” down to zero. Every open lead has a dated next step, and every closed lead has a reason.",
  ],
} as const satisfies Record<string, readonly [string, string]>;
