import type { Lang } from "./i18n/lang";

/**
 * "Neler yeni" notları: satış ekibine giden güncelleme duyuruları. En yeni en üstte.
 *
 * Kural: satış ekibinin gördüğü ya da kullandığı bir şeyi değiştiren her commit buraya yeni bir not ekler (ya da
 * aynı günün notunu genişletir). Yeni notun `id`'si değişince program açılışta pencereyi her kullanıcıya bir kez
 * gösterir. Görünmeyen (iç) değişiklikler buraya yazılmaz. Yalnız yöneticiyi ilgilendiren değişiklik `audience:
 * "managers"` ile yazılır: notu yalnız yönetici ve görüntüleyici görür, satışçıda pencere açılmaz.
 *
 * Yazım: her değişiklik tek madde, metni tek cümle. Başlık en çok WHATS_NEW_TITLE_MAX_WORDS, metin en çok
 * WHATS_NEW_TEXT_MAX_WORDS kelime (Türkçede ~15 hedeflenir). Yönetici ve satış personelinin anlayacağı sade dil:
 * teknik terim yok, "ne değişti, ne yapmalıyım". Ekrandaki düğme ve aşama adları aynen yazılır. Kullanıcının bir şey
 * yapması gerekmeyen küçük düzeltmeler ve ayrıntılar yazılmaz.
 */
export const WHATS_NEW_TITLE_MAX_WORDS = 6;
export const WHATS_NEW_TEXT_MAX_WORDS = 24;

export interface WhatsNewItem {
  title: string;
  text: string;
}

export interface WhatsNewRelease {
  /** Benzersiz ve sıralı: "YYYY-MM-DD" (aynı gün ikinci not "YYYY-MM-DD-2"). */
  id: string;
  /** Takvim günü, YYYY-MM-DD. */
  date: string;
  /** "managers": yalnız yönetici ve görüntüleyici görür (ör. yalnız onlara açık bir rapor). Yoksa herkes. */
  audience?: "managers";
  items: Record<Lang, WhatsNewItem[]>;
}

export const WHATS_NEW: readonly WhatsNewRelease[] = [
  {
    id: "2026-12-29",
    date: "2026-12-29",
    items: {
      tr: [
        {
          title: "Süzgeçlerde eski leadler de var",
          text: "Lead Listesi'nde süzgeç, arama, sıralama ve Excel'e aktar artık eski leadler dahil bütün leadlerinizle çalışır.",
        },
        {
          title: "Kişiler sayfası tam liste",
          text: "Kişiler sayfası artık ilk 500 kişiyle sınırlı değil, bütün kişileri gösterir.",
        },
      ],
      en: [
        {
          title: "Filters now include old leads",
          text: "In Lead List, filters, search, sorting and Export to Excel now work on all your leads, including the old ones.",
        },
        {
          title: "Contacts shows the full list",
          text: "The Contacts page is no longer limited to the first 500 people and now shows everyone.",
        },
      ],
      ar: [
        {
          title: "التصفية تشمل العملاء المحتملين القدامى",
          text: "في «قائمة العملاء» تشمل التصفية والبحث والترتيب و«تصدير إلى Excel» الآن جميع عملائك المحتملين، بمن فيهم القدامى.",
        },
        {
          title: "«جهات الاتصال» بالقائمة الكاملة",
          text: "لم تعد صفحة «جهات الاتصال» مقتصرة على أول 500 شخص، بل تعرض الجميع الآن.",
        },
      ],
      ru: [
        {
          title: "Фильтры учитывают и старые лиды",
          text: "В разделе «Список лидов» фильтры, поиск, сортировка и «Экспорт в Excel» теперь охватывают все ваши лиды, включая старые.",
        },
        {
          title: "«Контакты» показывают полный список",
          text: "Раздел «Контакты» больше не ограничен первыми 500 людьми и показывает всех.",
        },
      ],
    },
  },
  {
    id: "2026-12-28-2",
    date: "2026-12-28",
    items: {
      tr: [
        {
          title: "İngilizce ekranda harf düzeltmesi",
          text: "Program İngilizceyken başlık ve düğmelerde «Sign İn» gibi noktalı İ artık çıkmaz, «Sign In» yazar.",
        },
      ],
      en: [
        {
          title: "Letter fix in English",
          text: "Headings and buttons in English no longer show a Turkish dotted İ, so “Sign İn” now reads “Sign In”.",
        },
      ],
      ar: [
        {
          title: "تصحيح حرف في الواجهة الإنجليزية",
          text: "لم تعد العناوين والأزرار في الواجهة الإنجليزية تعرض الحرف التركي İ؛ فتظهر «Sign In» بدل «Sign İn».",
        },
      ],
      ru: [
        {
          title: "Исправлена буква в английском интерфейсе",
          text: "В заголовках и кнопках на английском больше нет турецкой İ: вместо «Sign İn» теперь «Sign In».",
        },
      ],
    },
  },
  {
    id: "2026-12-28",
    date: "2026-12-28",
    items: {
      tr: [
        {
          title: "Yeni seçenek: Teklif bekliyor",
          text: "Müşteri teklif istediyse İletişim kaydet'te «Teklif bekliyor» seçin; lead Üzerinde çalışılıyor'da kalır.",
        },
        {
          title: "Lead Listesi'nde teklif hatırlatıcısı",
          text: "Teklif bekleyen müşterinin adının altında «Teklif bekliyor» yazar; teklif gönderilince kaybolur.",
        },
        {
          title: "Sonraki takip artık zorunlu",
          text: "Açık lead için iletişim kaydederken sonraki takibin türünü ve tarihini girmeden kaydedilmez.",
        },
      ],
      en: [
        {
          title: "New option: Waiting for proposal",
          text: "If the customer asked for a proposal, choose “Waiting for proposal” in Log contact; the lead stays in Working on It.",
        },
        {
          title: "Proposal reminder in Lead List",
          text: "“Waiting for proposal” shows under the customer's name until the proposal is sent.",
        },
        {
          title: "Follow-up is now required",
          text: "When logging contact on an open lead, pick the next follow-up type and date before saving.",
        },
      ],
      ar: [
        {
          title: "خيار جديد: بانتظار عرض السعر",
          text: "إذا طلب العميل عرض سعر فاختر «بانتظار عرض السعر» في «تسجيل تواصل»؛ ويبقى العميل المحتمل في «قيد العمل».",
        },
        {
          title: "تذكير بعرض السعر في القائمة",
          text: "تظهر عبارة «بانتظار عرض السعر» تحت اسم العميل في «قائمة العملاء» إلى أن يُرسَل العرض.",
        },
        {
          title: "المتابعة التالية أصبحت إلزامية",
          text: "عند تسجيل تواصل لعميل محتمل مفتوح اختر نوع المتابعة التالية و«التاريخ والوقت» قبل الحفظ.",
        },
      ],
      ru: [
        {
          title: "Новый вариант: «Ждёт предложения»",
          text: "Если клиент попросил предложение, выберите «Ждёт предложения» в окне «Записать контакт»; лид остаётся в «В работе».",
        },
        {
          title: "Напоминание в списке лидов",
          text: "Под именем клиента в разделе «Список лидов» видно «Ждёт предложения», пока предложение не отправлено.",
        },
        {
          title: "Повторный контакт теперь обязателен",
          text: "При записи контакта по открытому лиду выберите тип повторного контакта и «Дата и время» до сохранения.",
        },
      ],
    },
  },
  {
    id: "2026-12-24",
    date: "2026-12-24",
    items: {
      tr: [
        {
          title: "Süzgeç menüsünde renkli simgeler",
          text: "Lead Listesi'nin sütun menülerinde müşteri durumu, pano ve temizlik grubu artık tablodaki renk ve simgesiyle görünür.",
        },
        {
          title: "Sıralama seçenekleri anlaşılır oldu",
          text: "Sütun menüsünde tarihler «Önce en yeni», sayılar «Azdan çoğa» diye sıralanır; seçili sıralamanın yanında işaret durur.",
        },
        {
          title: "Süzgeç menüsü kolay kapanır",
          text: "Açık sütun menüsünün okuna yeniden basınca menü kapanır; hiçbir değer seçili değilse «Uygula» basılamaz.",
        },
      ],
      en: [
        {
          title: "Coloured icons in filter menus",
          text: "In the Lead List column menus, customer status, board and cleanup group now show the table's colours and icons.",
        },
        {
          title: "Clearer sorting choices",
          text: "Column menus now sort dates by “Newest first” and numbers by “Low to high”; a tick marks the current choice.",
        },
        {
          title: "Filter menus close easily",
          text: "Press the arrow of an open column menu again to close it; “Apply” stays off while no value is selected.",
        },
      ],
      ar: [
        {
          title: "أيقونات ملوّنة في قوائم التصفية",
          text: "في قوائم أعمدة «قائمة العملاء» تظهر حالة العميل واللوحة ومجموعة التنظيف بألوان الجدول وأيقوناته.",
        },
        {
          title: "خيارات ترتيب أوضح",
          text: "تُرتَّب التواريخ في قائمة العمود بخيار «الأحدث أولًا» والأرقام بخيار «من الأقل إلى الأكثر»؛ وتظهر علامة بجانب الترتيب الحالي.",
        },
        {
          title: "إغلاق قائمة التصفية أسهل",
          text: "اضغط سهم قائمة العمود المفتوحة مرة أخرى لإغلاقها؛ ولا يعمل زر «تطبيق» ما لم تُحدَّد أي قيمة.",
        },
      ],
      ru: [
        {
          title: "Цветные значки в меню фильтра",
          text: "В меню столбцов раздела «Список лидов» статус клиента, доска и группа чистки показаны цветами и значками таблицы.",
        },
        {
          title: "Понятные варианты сортировки",
          text: "В меню столбца даты сортируются кнопкой «Сначала новые», числа кнопкой «По возрастанию»; текущий выбор отмечен галочкой.",
        },
        {
          title: "Меню фильтра легко закрыть",
          text: "Нажмите стрелку открытого меню столбца ещё раз, чтобы закрыть его; без выбранных значений кнопка «Применить» недоступна.",
        },
      ],
    },
  },
  {
    id: "2026-12-23-8",
    date: "2026-12-23",
    items: {
      tr: [
        {
          title: "Tablette tabloya daha çok yer",
          text: "Lead Listesi'nde sağa kaydırınca yalnız ad sütunu yerinde kalır, öteki sütunlara daha çok yer açılır.",
        },
        {
          title: "Tablette arama düğmesi",
          text: "Dar ekranda üst çubuktaki arama kutusu büyüteç düğmesi oldu; dokununca tam genişlikte açılır.",
        },
        {
          title: "Süzgeç menüsü ekrandan taşmaz",
          text: "Lead Listesi'nde sağ kenardaki sütunların süzgeç menüsü artık kesilmeden, bütünüyle ekranda açılır.",
        },
      ],
      en: [
        {
          title: "More room for the table",
          text: "On a tablet, only the name column stays in place when you scroll the Lead List sideways.",
        },
        {
          title: "Search button on tablets",
          text: "On narrow screens the search box in the top bar is now a magnifier button; tap it to open full width.",
        },
        {
          title: "Filter menus stay on screen",
          text: "In the Lead List, filter menus of columns near the right edge now open fully on screen.",
        },
      ],
      ar: [
        {
          title: "مساحة أكبر للجدول على الجهاز اللوحي",
          text: "عند التمرير الجانبي في «قائمة العملاء» يبقى عمود الاسم وحده ثابتًا، فتظهر أعمدة أكثر.",
        },
        {
          title: "زر البحث على الجهاز اللوحي",
          text: "على الشاشات الضيقة أصبح مربع البحث في الشريط العلوي زر عدسة؛ اضغطه ليفتح بعرض الشاشة.",
        },
        {
          title: "قائمة التصفية لا تخرج عن الشاشة",
          text: "في «قائمة العملاء» تفتح الآن قوائم تصفية الأعمدة القريبة من الحافة كاملةً داخل الشاشة.",
        },
      ],
      ru: [
        {
          title: "Больше места для таблицы",
          text: "На планшете при прокрутке раздела «Список лидов» вбок на месте остаётся только столбец с именем.",
        },
        {
          title: "Кнопка поиска на планшете",
          text: "На узком экране поле поиска в верхней панели стало кнопкой с лупой; нажмите её, и поле откроется во всю ширину.",
        },
        {
          title: "Меню фильтра не выходит за экран",
          text: "В разделе «Список лидов» меню фильтра у столбцов возле правого края теперь открывается целиком.",
        },
      ],
    },
  },
  {
    id: "2026-12-23-7",
    date: "2026-12-23",
    items: {
      tr: [
        {
          title: "Lead Listesi daha hızlı",
          text: "Sayfa başına 500 lead gösterirken seçim yapmak, aramaya yazmak ve hücre düzenlemek artık çok daha az bekletir.",
        },
      ],
      en: [
        {
          title: "The Lead List is faster",
          text: "With 500 leads per page, selecting leads, typing in the search box and editing cells now respond much sooner.",
        },
      ],
      ar: [
        {
          title: "«قائمة العملاء» أصبحت أسرع",
          text: "عند عرض 500 عميل في الصفحة، أصبح التحديد والكتابة في البحث وتعديل الخلايا أسرع استجابةً بكثير.",
        },
      ],
      ru: [
        {
          title: "«Список лидов» работает быстрее",
          text: "Когда на странице 500 лидов, выбор, ввод в поиске и правка ячеек теперь срабатывают намного быстрее.",
        },
      ],
    },
  },
  {
    id: "2026-12-23-6",
    date: "2026-12-23",
    items: {
      tr: [
        {
          title: "Lead Listesi'nde ok tuşlarıyla gezin",
          text: "Klavyede Tab ile tabloya gelin, ok tuşlarıyla hücreler arasında gezin, Enter ile hücreyi açın.",
        },
        {
          title: "Bağlantı sorununda liste kaybolmaz",
          text: "Liste yenilenemezse lead'ler ekranda kalır ve bir uyarı çıkar; «Tekrar dene» düğmesine basın.",
        },
      ],
      en: [
        {
          title: "Arrow keys in the Lead List",
          text: "Press Tab to reach the table, move between cells with the arrow keys and press Enter to open a cell.",
        },
        {
          title: "The list survives connection problems",
          text: "If the list can't refresh, your leads stay on screen with a warning; press “Retry”.",
        },
      ],
      ar: [
        {
          title: "مفاتيح الأسهم في «قائمة العملاء»",
          text: "اضغط Tab للوصول إلى الجدول، وتنقّل بين الخلايا بمفاتيح الأسهم، ثم اضغط Enter لفتح الخلية.",
        },
        {
          title: "القائمة لا تختفي عند مشكلة الاتصال",
          text: "إذا تعذّر تحديث القائمة يبقى العملاء على الشاشة ويظهر تنبيه؛ اضغط «إعادة المحاولة».",
        },
      ],
      ru: [
        {
          title: "Стрелки в разделе «Список лидов»",
          text: "Клавишей Tab перейдите к таблице, перемещайтесь по ячейкам стрелками и нажмите Enter, чтобы открыть ячейку.",
        },
        {
          title: "Список не пропадает при сбое связи",
          text: "Если список не обновился, лиды остаются на экране и появляется предупреждение; нажмите «Повторить».",
        },
      ],
    },
  },
  {
    id: "2026-12-23-5",
    date: "2026-12-23",
    items: {
      tr: [
        {
          title: "Bölüm adı kaydırınca da görünür",
          text: "Lead Listesi'nde tabloyu sağa kaydırınca hangi bölümde olduğunuz mavi bantta yazılı kalır.",
        },
        {
          title: "Telefonda uzun firma adı kısalır",
          text: "Telefondaki lead kartında uzun firma adı tek satıra sığacak kadar kısalır; tam adı lead sayfasındadır.",
        },
      ],
      en: [
        {
          title: "Section name stays in view",
          text: "When you scroll the Lead List sideways, the blue band keeps showing which section you are in.",
        },
        {
          title: "Long company names shortened on phones",
          text: "On the phone lead card a long company name is shortened to fit one line; the full name is on the lead page.",
        },
      ],
      ar: [
        {
          title: "اسم القسم يبقى ظاهرًا",
          text: "عند تمرير الجدول أفقيًا في «قائمة العملاء» يبقى اسم القسم الذي أنت فيه ظاهرًا في الشريط الأزرق.",
        },
        {
          title: "اختصار أسماء الشركات الطويلة في الهاتف",
          text: "في بطاقة العميل على الهاتف يُختصر اسم الشركة الطويل ليتسع في سطر واحد؛ الاسم الكامل في صفحة العميل.",
        },
      ],
      ru: [
        {
          title: "Название раздела остаётся на виду",
          text: "При прокрутке таблицы вбок в разделе «Список лидов» синяя полоса показывает, в каком разделе таблицы вы находитесь.",
        },
        {
          title: "Длинные названия компаний сокращаются",
          text: "В карточке лида на телефоне длинное название компании сокращается до одной строки; полностью оно указано на странице лида.",
        },
      ],
    },
  },
  {
    id: "2026-12-23-4",
    date: "2026-12-23",
    items: {
      tr: [
        {
          title: "Panosu adın yanında görünür",
          text: "Lead Listesi'nde adın yanındaki renkli numara, lead'in Pano'daki sütunudur; sağa kaydırmadan hangi panoda olduğunu görürsünüz.",
        },
        {
          title: "Geciken iş kırmızı yazılır",
          text: "«Sonraki adım» sütununda geciken iş kırmızı, bugünkü iş yeşil görünür; önce kırmızıları arayın.",
        },
        {
          title: "Müşterinin dönüşü yeşil etikette",
          text: "Mail, WhatsApp ve diğer kanallarda müşterinin döndüğü tarih artık yeşil etiketle öne çıkar.",
        },
      ],
      en: [
        {
          title: "Board column next to the name",
          text: "In the Lead List, the coloured number next to a name is the lead's Board column, so you see it without scrolling.",
        },
        {
          title: "Overdue tasks are shown in red",
          text: "In the “Next step” column, overdue tasks are red and today's tasks are green; call the red ones first.",
        },
        {
          title: "Customer replies in a green tag",
          text: "For email, WhatsApp and other channels, the date the customer replied now stands out in a green tag.",
        },
      ],
      ar: [
        {
          title: "عمود اللوحة بجانب الاسم",
          text: "في «قائمة العملاء» يدل الرقم الملوّن بجانب الاسم على عمود العميل المحتمل في اللوحة، فتراه دون تمرير الجدول.",
        },
        {
          title: "المهام المتأخرة باللون الأحمر",
          text: "في عمود «الخطوة التالية» تظهر المهام المتأخرة بالأحمر ومهام اليوم بالأخضر؛ ابدأ بالاتصال بأصحاب المهام الحمراء.",
        },
        {
          title: "رد العميل في علامة خضراء",
          text: "في البريد وواتساب وبقية القنوات يظهر تاريخ رد العميل الآن في علامة خضراء بارزة.",
        },
      ],
      ru: [
        {
          title: "Колонка доски рядом с именем",
          text: "В разделе «Список лидов» цветной номер рядом с именем показывает колонку лида на доске; прокручивать таблицу не нужно.",
        },
        {
          title: "Просроченные задачи выделены красным",
          text: "В столбце «Следующий шаг» просроченные задачи красные, а сегодняшние зелёные; начинайте звонить с красных.",
        },
        {
          title: "Ответ клиента в зелёной метке",
          text: "Для почты, WhatsApp и других каналов дата ответа клиента теперь выделена зелёной меткой.",
        },
      ],
    },
  },
  {
    id: "2026-12-23-3",
    date: "2026-12-23",
    items: {
      tr: [
        {
          title: "«Aşama» yerine artık «Pano»",
          text: "Lead'in panodaki yeri her ekranda «Pano» adıyla görünür, müşteri durumuyla karışmaz; lead'lerinizde hiçbir şey değişmedi.",
        },
        {
          title: "Kaybedildi, «Pano değiştir» menüsünde",
          text: "Lead'leri seçip alttaki «Pano değiştir» düğmesine basın; «Kaybedildi» artık diğer seçeneklerle aynı menüdedir.",
        },
      ],
      en: [
        {
          title: "“Board” instead of “Stage”",
          text: "A lead's place on the board is now called “Board” on every screen, so it isn't confused with customer status; your leads are unchanged.",
        },
        {
          title: "Lost is under “Move on board”",
          text: "Select leads and press “Move on board” at the bottom; “Lost” is now in the same menu as the other options.",
        },
      ],
      ar: [
        {
          title: "«اللوحة» بدلًا من «المرحلة»",
          text: "مكان العميل المحتمل على اللوحة يظهر الآن باسم «اللوحة» في كل الشاشات حتى لا يختلط بحالة العميل؛ لم يتغير شيء في عملائك.",
        },
        {
          title: "«تمت الخسارة» ضمن «نقل على اللوحة»",
          text: "حدّد العملاء المحتملين واضغط «نقل على اللوحة» في الأسفل؛ أصبح «تمت الخسارة» في القائمة نفسها مع بقية الخيارات.",
        },
      ],
      ru: [
        {
          title: "«Доска» вместо «Этап»",
          text: "Место лида на доске теперь везде называется «Доска», чтобы не путать его со статусом клиента; сами лиды не изменились.",
        },
        {
          title: "«Проиграно» в меню «Переместить на доске»",
          text: "Выберите лиды и нажмите внизу «Переместить на доске»; «Проиграно» теперь в одном меню с остальными вариантами.",
        },
      ],
    },
  },
  {
    id: "2026-12-23-2",
    date: "2026-12-23",
    items: {
      tr: [
        {
          title: "Toplu müşteri durumu verme",
          text: "Lead'leri seçip alttaki «Müşteri durumu ver» düğmesinden durumu seçin; seçtiğiniz lead'lerin durumu birlikte değişir.",
        },
        {
          title: "Renkli ve simgeli seçenekler",
          text: "Pano ve müşteri durumu seçenekleri Lead Listesi'nde ve toplu seçimde artık kendi rengi ve simgesiyle görünür.",
        },
      ],
      en: [
        {
          title: "Set customer status in bulk",
          text: "Select leads, press “Set customer status” at the bottom and pick a status; all selected leads change together.",
        },
        {
          title: "Options with colours and icons",
          text: "Board and customer status options in the Lead List and in bulk selection now show their own colour and icon.",
        },
      ],
      ar: [
        {
          title: "تحديد حالة العميل لعدة عملاء",
          text: "حدّد العملاء المحتملين، واضغط «تحديد حالة العميل» في الأسفل، واختر الحالة؛ تتغير حالة كل العملاء المحددين معًا.",
        },
        {
          title: "خيارات بألوان ورموز",
          text: "خيارات اللوحة وحالة العميل في «قائمة العملاء المحتملين» وفي التحديد الجماعي تظهر الآن بلونها ورمزها.",
        },
      ],
      ru: [
        {
          title: "Статус клиента сразу нескольким лидам",
          text: "Выберите лиды, нажмите внизу «Указать статус клиента» и выберите статус; он изменится у всех выбранных лидов сразу.",
        },
        {
          title: "Варианты с цветом и значком",
          text: "Колонки доски и статусы клиента в разделе «Список лидов» и при массовом выборе теперь показаны своим цветом и значком.",
        },
      ],
    },
  },
  {
    id: "2026-12-23",
    date: "2026-12-23",
    items: {
      tr: [
        {
          title: "Kaybedilen lead 1 yıl sonra döner",
          text: "Kaybedildi'de 1 yılı dolan lead kendiliğinden Yeni lead'e geçer; size kaç lead'in döndüğü bildirilir, müşteriyle yeniden iletişime geçin.",
        },
      ],
      en: [
        {
          title: "Lost leads return after 1 year",
          text: "A lead that has been in Lost for 1 year moves to New lead by itself; you get one notification, so contact them again.",
        },
      ],
      ar: [
        {
          title: "العميل الخاسر يعود بعد سنة",
          text: "العميل الذي مضت عليه سنة في «تمت الخسارة» ينتقل تلقائيًا إلى «عميل محتمل جديد»؛ يصلك إشعار واحد بالعدد، فتواصل معه من جديد.",
        },
      ],
      ru: [
        {
          title: "Проигранный лид возвращается через год",
          text: "Лид, который пробыл год на этапе «Проиграно», сам переходит на этап «Новый лид»; придёт одно уведомление, свяжитесь с клиентом снова.",
        },
      ],
    },
  },
  {
    id: "2026-12-22-2",
    date: "2026-12-22",
    audience: "managers",
    items: {
      tr: [
        {
          title: "Bugün'de Sorumlu süzgeci",
          text: "Bugün'de «Sorumlu» listesinden bir kişi seçin; yalnız onun işleri kalır, «Tümünü seç» de yalnız onları işaretler.",
        },
        {
          title: "Sorumluyu toplu değiştirme",
          text: "Seçtiğiniz lead'leri «Sorumlu değiştir» ile tek seferde başka birine verin ya da ortak havuza bırakın.",
        },
        {
          title: "Toplu işlemler Loglar'da tek satır",
          text: "Loglar'da toplu işlem «117 lead» gibi tek satırda görünür; satıra tıklayınca içindeki lead'ler açılır.",
        },
      ],
      en: [
        {
          title: "Owner filter on Today",
          text: 'On Today, pick a person under "Owner"; only their tasks stay, and "Select all" marks only those.',
        },
        {
          title: "Change the owner in bulk",
          text: 'Give the selected leads to someone else or release them to the shared pool at once with "Change owner".',
        },
        {
          title: "Bulk actions on one log line",
          text: 'In Logs, a bulk action shows as one line such as "117 leads"; click the line to see the leads in it.',
        },
      ],
      ar: [
        {
          title: "تصفية حسب المسؤول في «اليوم»",
          text: "اختر شخصًا من قائمة «المسؤول» في صفحة «اليوم»؛ تبقى مهامه فقط، و«تحديد الكل» يحدد مهامه وحدها.",
        },
        {
          title: "تغيير المسؤول دفعة واحدة",
          text: "أسند العملاء المحددين إلى شخص آخر أو أعدهم إلى المجموعة المشتركة دفعة واحدة عبر «تغيير المسؤول».",
        },
        {
          title: "الإجراء الجماعي في سطر واحد",
          text: "يظهر الإجراء الجماعي في «السجلات» سطرًا واحدًا مع عدد العملاء؛ اضغط على السطر لعرض العملاء الذين شملهم.",
        },
      ],
      ru: [
        {
          title: "Фильтр «Ответственный» на странице «Сегодня»",
          text: "На странице «Сегодня» выберите человека в списке «Ответственный»; останутся только его задачи, и «Выбрать все» отметит только их.",
        },
        {
          title: "Массовая смена ответственного",
          text: "Передайте выбранные лиды другому человеку или верните их в общий пул одним действием «Сменить ответственного».",
        },
        {
          title: "Массовые действия одной строкой",
          text: "В разделе «Журнал» массовое действие показано одной строкой с числом лидов; нажмите на неё, чтобы увидеть сами лиды.",
        },
      ],
    },
  },
  {
    id: "2026-12-22",
    date: "2026-12-22",
    items: {
      tr: [
        {
          title: "Birden çok lead'i birlikte seçin",
          text: "Bugün ve Lead Listesi'nde kutucukları işaretleyin ya da «Tümünü seç» deyin; işlem düğmeleri ekranın altında açılır.",
        },
        {
          title: "Toplu Kaybedildi ve pano değişikliği",
          text: "«Pano değiştir» ile seçilen lead'lerin hepsini tek seferde taşıyın; neden bir kez sorulur.",
        },
        {
          title: "Yanlış olursa geri alın",
          text: "Sonuç penceresindeki «Geri al» düğmesi, taşınan lead'leri 10 dakika içinde önceki aşamasına döndürür.",
        },
        {
          title: "Toplu değişiklik zaman çizelgesinde yazar",
          text: "Lead sayfasındaki «Zaman çizelgesi»nde, toplu işlemle değişen aşamanın yanında «Toplu işlem» etiketi görünür.",
        },
        {
          title: "Kimin adına yapıldığı da yazar",
          text: "Yönetici sizin lead'lerinizde toplu aşama değişikliği yaparsa «Zaman çizelgesi»nde hem sizin hem yöneticinin adı görünür.",
        },
      ],
      en: [
        {
          title: "Select several leads at once",
          text: 'On Today and in the Lead List, tick the boxes or use "Select all"; the action buttons open at the bottom.',
        },
        {
          title: "Move many leads together",
          text: 'Use "Move on board" to move all selected leads at once; the reason is asked only once.',
        },
        {
          title: "Undo if something is wrong",
          text: 'The "Undo" button in the result window returns the moved leads to their previous stage within 10 minutes.',
        },
        {
          title: "Bulk changes marked in the timeline",
          text: 'On the lead page, the "Timeline" shows a "Bulk action" tag next to stages changed in bulk.',
        },
        {
          title: "Shows on whose behalf",
          text: 'When a manager changes the stage of your leads in bulk, the "Timeline" shows both your name and the manager\'s.',
        },
      ],
      ar: [
        {
          title: "تحديد عدة عملاء معًا",
          text: "في «اليوم» وقائمة العملاء ضع علامة في المربعات أو اختر «تحديد الكل»؛ تظهر أزرار الإجراءات أسفل الشاشة.",
        },
        {
          title: "نقل عدة عملاء دفعة واحدة",
          text: "انقل كل العملاء المحددين دفعة واحدة عبر «نقل على اللوحة»؛ يُطلب السبب مرة واحدة فقط.",
        },
        {
          title: "تراجع إذا حدث خطأ",
          text: "زر «تراجع» في نافذة النتيجة يعيد العملاء المنقولين إلى مرحلتهم السابقة خلال 10 دقائق.",
        },
        {
          title: "الإجراء الجماعي في السجل الزمني",
          text: "في صفحة العميل يعرض «السجل الزمني» علامة «إجراء جماعي» بجانب المرحلة التي تغيرت ضمن إجراء جماعي.",
        },
        {
          title: "يظهر أيضًا نيابةً عمّن",
          text: "إذا غيّر المدير مرحلة عملائك بإجراء جماعي، يعرض «السجل الزمني» اسمك واسم المدير معًا.",
        },
      ],
      ru: [
        {
          title: "Выбирайте сразу несколько лидов",
          text: "На странице «Сегодня» и в списке лидов отметьте нужные строки или нажмите «Выбрать все»; кнопки действий появятся внизу экрана.",
        },
        {
          title: "Массовый перенос лидов",
          text: "Перенесите все выбранные лиды сразу кнопкой «Переместить на доске»; причина спрашивается один раз.",
        },
        {
          title: "Ошиблись — отмените",
          text: "Кнопка «Отменить» в окне результата в течение 10 минут вернёт перенесённые лиды на прежний этап.",
        },
        {
          title: "Массовые действия в хронологии",
          text: "На странице лида в разделе «Хронология» рядом с этапом, изменённым массово, стоит метка «Массовое действие».",
        },
        {
          title: "Видно, от чьего имени",
          text: "Если руководитель массово изменит этап ваших лидов, в разделе «Хронология» будут видны и ваше имя, и имя руководителя.",
        },
      ],
    },
  },
  {
    id: "2026-12-21",
    date: "2026-12-21",
    items: {
      tr: [
        {
          title: "«Tamamla…» artık aşamayı da değiştirir",
          text: "Bugün'de «Tamamla…» penceresinde «Lead'in aşaması» satırından sütunu seçin; iş tamamlanır ve lead örneğin «Kaybedildi» olur.",
        },
        {
          title: "Aşamayı siz seçersiniz",
          text: "«İletişim kaydet» penceresinde sonuç sütunu yalnız önerir; lead'i ilerideki her sütuna siz taşıyabilirsiniz.",
        },
        {
          title: "Kaybedilen lead'i geri almak",
          text: "«Kaybedildi» sütunundaki lead'i taşımayı denediğinizde uyarı çıkar; geri almak için teknik ekibe bildirin.",
        },
      ],
      en: [
        {
          title: '"Complete…" now moves the stage too',
          text: 'On Today, pick the column under "Lead stage" in the "Complete…" window; the task closes and the lead moves, for example to "Lost".',
        },
        {
          title: "You choose the stage",
          text: 'In the "Log contact" window the outcome only suggests a column; you can move the lead to any later column.',
        },
        {
          title: "Bringing back a lost lead",
          text: 'Trying to move a lead out of "Lost" now shows a warning; to bring it back, notify the technical team.',
        },
      ],
      ar: [
        {
          title: "«إكمال…» يغيّر المرحلة أيضًا",
          text: "في «اليوم» اختر العمود من سطر «مرحلة العميل المحتمل» في نافذة «إكمال…»؛ يكتمل النشاط ويصبح العميل مثلًا «تمت الخسارة».",
        },
        {
          title: "أنت تختار المرحلة",
          text: "في نافذة «تسجيل تواصل» تقترح النتيجة العمود فقط؛ ويمكنك نقل العميل المحتمل إلى أي عمود لاحق.",
        },
        {
          title: "إعادة عميل محتمل خاسر",
          text: "عند محاولة نقل عميل محتمل من عمود «تمت الخسارة» يظهر تنبيه؛ ولإعادته أبلغ الفريق التقني.",
        },
      ],
      ru: [
        {
          title: "«Завершить…» теперь меняет и этап",
          text: "В разделе «Сегодня» в окне «Завершить…» выберите колонку в строке «Этап лида»; задача завершится, а лид перейдёт, например, в «Проиграно».",
        },
        {
          title: "Этап выбираете вы",
          text: "В окне «Записать контакт» результат только предлагает колонку; вы можете перевести лид в любую следующую колонку.",
        },
        {
          title: "Как вернуть проигранный лид",
          text: "При попытке перенести лид из колонки «Проиграно» появится предупреждение; чтобы вернуть его, сообщите технической команде.",
        },
      ],
    },
  },
  {
    id: "2026-12-17-2",
    date: "2026-12-17",
    audience: "managers",
    items: {
      tr: [
        {
          title: "Havuzu dağıt yalnız satışçılara",
          text: "«Havuzu dağıt» penceresinde artık yalnız satışçılar listelenir; yöneticiler rastgele dağıtımdan lead almaz.",
        },
      ],
      en: [
        {
          title: "Distribute pool goes to reps only",
          text: 'The "Distribute pool" window now lists only sales reps; managers no longer receive leads from random distribution.',
        },
      ],
      ar: [
        {
          title: "«توزيع المجموعة» للمندوبين فقط",
          text: "تعرض نافذة «توزيع المجموعة» الآن مندوبي المبيعات فقط؛ لم يعد المديرون يتلقون عملاء من التوزيع العشوائي.",
        },
      ],
      ru: [
        {
          title: "«Распределить пул» только менеджерам",
          text: "В окне «Распределить пул» теперь только менеджеры; руководители больше не получают лиды при случайном распределении.",
        },
      ],
    },
  },
  {
    id: "2026-12-17",
    date: "2026-12-17",
    items: {
      tr: [
        {
          title: "Kaybedilen lead'ler Bugün'de görünmez",
          text: "Kaybedildi sütunundaki lead'lerin açık işleri artık Bugün sayfasında ve menüdeki sayıda görünmez; işi lead'in sayfasında bulursunuz.",
        },
        {
          title: "Sorumlu listesinde yöneticiler ayrı",
          text: "Sorumlu listelerinde önce satışçılar, altta ayrı bir «Yöneticiler» grubunda yöneticiler görünür.",
        },
      ],
      en: [
        {
          title: "Lost leads leave Today",
          text: "Open tasks of leads in Lost no longer appear on Today or in the menu count; find them on the lead's page.",
        },
        {
          title: "Managers listed separately under Owner",
          text: 'Owner lists now show sales reps first and managers below in a separate "Managers" group.',
        },
      ],
      ar: [
        {
          title: "عملاء «تمت الخسارة» خارج «اليوم»",
          text: "لم تعد المهام المفتوحة للعملاء المحتملين في عمود «تمت الخسارة» تظهر في صفحة «اليوم» ولا في عدّاد القائمة؛ تجدها في صفحة العميل المحتمل.",
        },
        {
          title: "المديرون في مجموعة منفصلة",
          text: "تعرض قوائم «المسؤول» مندوبي المبيعات أولًا، ثم المديرين في مجموعة منفصلة باسم «المديرون».",
        },
      ],
      ru: [
        {
          title: "Проигранные лиды скрыты из «Сегодня»",
          text: "Открытые задачи лидов из колонки «Проиграно» больше не показываются на странице «Сегодня» и в счётчике меню; ищите их на странице лида.",
        },
        {
          title: "Руководители в отдельной группе",
          text: "В списках «Ответственный» сначала идут менеджеры, а руководители ниже, в отдельной группе «Руководители».",
        },
      ],
    },
  },
  {
    id: "2026-12-16-2",
    date: "2026-12-16",
    items: {
      tr: [
        {
          title: "Dönüş alındı: İlgili ya da İlgisiz",
          text: "Temas kaydında Dönüş alındı · İlgili lead'i Üzerinde çalışılıyor'a, Dönüş alındı · İlgisiz Kaybedildi'ye taşır.",
        },
        {
          title: "Kartlarda son temas etiketi",
          text: "Pano kartlarında son temasın sonucu etiket olarak görünür: Dönüş bekleniyor ya da Dönüş alındı.",
        },
        {
          title: "Sonuç listesi sadeleşti",
          text: "Temas kaydında Takip edilecek ve Olumsuz kalktı; müşteri vazgeçtiyse Dönüş alındı · İlgisiz seçin.",
        },
      ],
      en: [
        {
          title: "Reply received: Interested or not",
          text: "When logging contact, Reply received · Interested moves the lead to Working on It and Reply received · Not interested to Lost.",
        },
        {
          title: "Last contact tag on cards",
          text: "Board cards show the last contact result as a tag: Awaiting reply or Reply received.",
        },
        {
          title: "Shorter result list",
          text: "To follow up and Negative are gone when logging contact; if the customer drops out, pick Reply received · Not interested.",
        },
      ],
      ar: [
        {
          title: "«تم استلام الرد» بخيارين",
          text: "في تسجيل التواصل ينقل «تم استلام الرد · مهتم» العميل المحتمل إلى «قيد العمل»، و«تم استلام الرد · غير مهتم» إلى «تمت الخسارة».",
        },
        {
          title: "وسم آخر تواصل على البطاقات",
          text: "تعرض بطاقات «اللوحة» نتيجة آخر تواصل كوسم: «بانتظار الرد» أو «تم استلام الرد».",
        },
        {
          title: "قائمة النتائج أصبحت أقصر",
          text: "أُزيلت «للمتابعة» و«سلبي» من تسجيل التواصل؛ إذا تراجع العميل فاختر «تم استلام الرد · غير مهتم».",
        },
      ],
      ru: [
        {
          title: "«Ответ получен»: два варианта",
          text: "При записи контакта «Ответ получен · Заинтересован» переводит лид в «В работе», а «Ответ получен · Не заинтересован» — в «Проиграно».",
        },
        {
          title: "Метка последнего контакта на карточках",
          text: "На карточках доски результат последнего контакта виден как метка: «Ждём ответа» или «Ответ получен».",
        },
        {
          title: "Список результатов стал короче",
          text: "При записи контакта убраны «Нужен повторный контакт» и «Отказ»; если клиент отказался, выберите «Ответ получен · Не заинтересован».",
        },
      ],
    },
  },
  {
    id: "2026-12-16",
    date: "2026-12-16",
    items: {
      tr: [
        {
          title: "Görüşme zamanı sorulmuyor",
          text: "İletişim kaydında, aşama değiştirirken ve yeni lead eklerken görüşme zamanı sorulmaz; kayıt anı yazılır.",
        },
      ],
      en: [
        {
          title: "No contact time question",
          text: "Log contact, stage changes and new leads no longer ask when you spoke; the save time is used.",
        },
      ],
      ar: [
        {
          title: "لم يعد وقت التواصل مطلوبًا",
          text: "لم يعد «تسجيل تواصل» وتغيير المرحلة وإضافة عميل محتمل جديد تسأل عن وقت التواصل؛ يُسجَّل وقت الحفظ.",
        },
      ],
      ru: [
        {
          title: "Время контакта не спрашивается",
          text: "«Записать контакт», смена этапа и новый лид больше не спрашивают время контакта; записывается время сохранения.",
        },
      ],
    },
  },
  {
    id: "2026-12-15",
    date: "2026-12-15",
    items: {
      tr: [
        {
          title: "Lead temizliği sekmesi",
          text: "Raporlar'da Lead temizliği sekmesi açık lead'leri gruplara ayırır ve her grupta ne yapacağınızı yazar; en üstteki gruptan başlayın.",
        },
        {
          title: "Sonraki adım zorunlu",
          text: "Müşteri cevap verdiyse ve lead açık kalıyorsa temas kaydında tarihli sonraki adım girin ya da Sonraya bırak düğmesini kullanın.",
        },
      ],
      en: [
        {
          title: "Lead cleanup tab",
          text: "In Reports, the Lead cleanup tab sorts open leads into groups and says what to do in each; start with the top group.",
        },
        {
          title: "Next step required",
          text: "If the customer has replied and the lead stays open, add a dated next step when logging a contact, or use Follow up later.",
        },
      ],
      ar: [
        {
          title: "تبويب تنظيف العملاء المحتملين",
          text: "في «التقارير» يقسّم تبويب «تنظيف العملاء المحتملين» العملاء المفتوحين إلى مجموعات ويذكر المطلوب في كل منها؛ ابدأ بالمجموعة العليا.",
        },
        {
          title: "الخطوة التالية مطلوبة",
          text: "إذا ردّ العميل وبقي العميل المحتمل مفتوحًا فأضف خطوة تالية بتاريخ عند تسجيل التواصل، أو استخدم «متابعة لاحقة».",
        },
      ],
      ru: [
        {
          title: "Вкладка «Чистка лидов»",
          text: "В «Отчётах» вкладка «Чистка лидов» делит открытые лиды на группы и подсказывает, что делать в каждой; начните с верхней группы.",
        },
        {
          title: "Следующий шаг обязателен",
          text: "Если клиент ответил и лид остаётся открытым, при записи контакта добавьте следующий шаг с датой или нажмите «Отложить на потом».",
        },
      ],
    },
  },
  {
    id: "2026-12-14-6",
    date: "2026-12-14",
    items: {
      tr: [
        {
          title: "Tarayıcı çevirisi kapatıldı",
          text: "Çeviri boş ekrana yol açabiliyordu; dilinizi programdaki dil menüsünden seçin, hata uyarısı çıkarsa Sayfayı yenile düğmesine basın.",
        },
      ],
      en: [
        {
          title: "Browser translation is off",
          text: "Translation could blank the screen; choose your language from the program's language menu, and press Refresh the page if an error appears.",
        },
      ],
      ar: [
        {
          title: "إيقاف ترجمة المتصفح",
          text: "كانت الترجمة قد تسبب شاشة فارغة؛ اختر لغتك من قائمة اللغة في البرنامج، واضغط «تحديث الصفحة» إذا ظهر خطأ.",
        },
      ],
      ru: [
        {
          title: "Перевод в браузере отключён",
          text: "Перевод мог вызывать пустой экран; выберите язык в меню языка программы, а при ошибке нажмите «Обновить страницу».",
        },
      ],
    },
  },
  {
    id: "2026-12-14-5",
    date: "2026-12-14",
    audience: "managers",
    items: {
      tr: [
        {
          title: "Excel işlemleri Diğer menüsünde",
          text: "Lead Listesinde Excel'e aktar, Excel'den içe aktar ve Test lead'leri artık sağ üstteki Diğer menüsünde.",
        },
      ],
      en: [
        {
          title: "Excel actions moved to More",
          text: "On the Lead List, Export to Excel, Import from Excel and Test leads are now in the More menu at the top right.",
        },
      ],
      ar: [
        {
          title: "عمليات Excel في قائمة المزيد",
          text: "في قائمة العملاء أصبح التصدير إلى Excel والاستيراد منه والعملاء التجريبيون داخل قائمة «المزيد» في أعلى الصفحة.",
        },
      ],
      ru: [
        {
          title: "Excel теперь в меню «Ещё»",
          text: "В разделе «Список лидов» кнопки «Экспорт в Excel», «Импорт из Excel» и «Тестовые лиды» теперь в меню «Ещё» справа вверху.",
        },
      ],
    },
  },
  {
    id: "2026-12-14-4",
    date: "2026-12-14",
    items: {
      tr: [
        {
          title: "Eski formlar için tek seçim",
          text: "Lead Listesi ve panoda Eski formlar yanındaki Tümü, Yalnız eski ve Hariç seçeneklerinden birine basın; geçerli seçim hep görünür.",
        },
        {
          title: "Sayfa okları düzeldi",
          text: "Lead Listesinde sayfa okları artık sonraki ve önceki sayfayı açıyor.",
        },
      ],
      en: [
        {
          title: "One choice for old forms",
          text: "On the list and board, pick All, Only old or Exclude next to Old forms; the current choice is always visible.",
        },
        {
          title: "Page arrows fixed",
          text: "The page arrows on the Lead List now open the next and previous pages.",
        },
      ],
      ar: [
        {
          title: "اختيار واحد للنماذج القديمة",
          text: "في القائمة واللوحة اختر «الكل» أو «القديمة فقط» أو «استبعاد» بجانب «النماذج القديمة»، ويبقى اختيارك ظاهراً دائماً.",
        },
        {
          title: "إصلاح أسهم الصفحات",
          text: "أصبحت أسهم الصفحات في قائمة العملاء تفتح الصفحة التالية والسابقة.",
        },
      ],
      ru: [
        {
          title: "Один выбор для старых форм",
          text: "В разделах «Список лидов» и «Доска» выберите «Все», «Только старые» или «Исключить» рядом с фильтром «Старые формы»; текущий выбор всегда виден.",
        },
        {
          title: "Стрелки страниц исправлены",
          text: "В разделе «Список лидов» стрелки страниц теперь открывают следующую и предыдущую страницу.",
        },
      ],
    },
  },
  {
    id: "2026-12-14-3",
    date: "2026-12-14",
    items: {
      tr: [
        {
          title: "Eski form leadlerini tek tıkla ayırın",
          text: "Lead Listesi ve panoda eski form leadlerini tek tıkla yalnız gösterebilir ya da gizleyebilirsiniz; her birinde Eski form etiketi de var.",
        },
      ],
      en: [
        {
          title: "Separate old form leads instantly",
          text: "On the list and board, one click shows only old form leads or hides them; each carries an Old form tag.",
        },
      ],
      ar: [
        {
          title: "افصل عملاء النماذج القدامى بنقرة",
          text: "في القائمة واللوحة يمكنك بنقرة واحدة عرضهم وحدهم أو إخفاؤهم؛ ويحمل كل منهم وسم «نموذج قديم».",
        },
      ],
      ru: [
        {
          title: "Старые формы — одним щелчком",
          text: "В разделах «Список лидов» и «Доска» один щелчок показывает только лиды из старых форм или скрывает их; у каждого есть метка «Старая форма».",
        },
      ],
    },
  },
  {
    id: "2026-12-14-2",
    date: "2026-12-14",
    items: {
      tr: [
        {
          title: "Mail atılan eski leadler işaretlendi",
          text: "Eski form leadlerinden daha önce e-posta gönderilen 1.617'si İletişim kuruldu'ya alındı; her mailin tarihi ve gönderen hesap temas geçmişinde yazıyor.",
        },
      ],
      en: [
        {
          title: "Emailed old leads marked Contacted",
          text: "1,617 old form leads we had already emailed are now in Contacted; each email's date and sending account is in the contact history.",
        },
      ],
      ar: [
        {
          title: "تعليم العملاء القدامى الذين راسلناهم",
          text: "نُقل 1617 عميلاً محتملاً قديماً سبق أن راسلناهم بالبريد إلى «تم التواصل»؛ تاريخ كل رسالة والحساب المرسل مدوَّنان في سجل التواصل.",
        },
      ],
      ru: [
        {
          title: "Старые лиды с письмами отмечены",
          text: "1617 лидов из старых форм, которым уже отправляли письмо, перенесены в «Контакт установлен»; дата письма и аккаунт отправителя есть в истории контактов.",
        },
      ],
    },
  },
  {
    id: "2026-12-14",
    date: "2026-12-14",
    items: {
      tr: [
        {
          title: "Eski form leadleri ortak havuzda",
          text: "Kampanya form verisi Exceli'ndeki 1.864 eski lead ortak havuza eklendi; listenin üstünde Eski formlar için Yalnız eski seçerek bulabilirsiniz.",
        },
      ],
      en: [
        {
          title: "Old form leads in shared pool",
          text: "1,864 older leads from the campaign form Excel are now in the shared pool; choose Only old above the list to find them.",
        },
      ],
      ar: [
        {
          title: "عملاء النماذج القدامى في المجموعة المشتركة",
          text: "أُضيف 1864 عميلاً محتملاً قديماً من ملف Excel لبيانات نماذج الحملات إلى المجموعة المشتركة؛ اعثر عليهم باختيار «القديمة فقط» أعلى القائمة.",
        },
      ],
      ru: [
        {
          title: "Лиды старых форм в общем пуле",
          text: "1864 старых лида из Excel-файла формы кампании добавлены в общий пул; чтобы найти их, выберите «Только старые» над списком.",
        },
      ],
    },
  },
  {
    id: "2026-12-11-2",
    date: "2026-12-11",
    items: {
      tr: [
        {
          title: "Proforma işaretini buradan verin",
          text: "Leadi Sıcak lead'e taşırken UnixPadelST'de proforma bekleyen sipariş sorulur; seçerseniz orada da Proforma gönderildi olarak işaretlenir.",
        },
      ],
      en: [
        {
          title: "Mark the proforma from here",
          text: "Moving a lead to Hot lead now lists orders waiting for a proforma in UnixPadelST; tick one to mark it sent there.",
        },
      ],
      ar: [
        {
          title: "حدّد إرسال الفاتورة المبدئية من هنا",
          text: "عند نقل العميل المحتمل إلى «عميل محتمل ساخن» تُعرض طلبات UnixPadelST التي تنتظر الفاتورة المبدئية؛ حدّد الطلب ليُعلَّم هناك كمُرسَل.",
        },
      ],
      ru: [
        {
          title: "Отметьте проформу прямо здесь",
          text: "При переносе лида в «Горячий лид» показываются заказы в UnixPadelST, ждущие проформу; отметьте заказ, и там он станет «Проформа отправлена».",
        },
      ],
    },
  },
  {
    id: "2026-12-11",
    date: "2026-12-11",
    audience: "managers",
    items: {
      tr: [
        {
          title: "Yöneticiye zorunlu alan yok",
          text: "Yönetici ekran görüntüsü, kanal ve saat, Kaybedildi notu, takip notu ve dönüş sorusu girmeden kaydeder; kayıp nedeni ve tutar yine gerekir.",
        },
      ],
      en: [
        {
          title: "No mandatory fields for admins",
          text: "Admins save without a screenshot, channel and time, Lost note, follow-up note or reply question; lost reason and amount are still required.",
        },
      ],
      ar: [
        {
          title: "لا حقول إلزامية للمدير",
          text: "يحفظ المدير دون لقطة شاشة أو قناة ووقت أو ملاحظة الخسارة أو ملاحظة المتابعة أو سؤال الرد؛ سبب الخسارة والمبلغ ما زالا مطلوبين.",
        },
      ],
      ru: [
        {
          title: "Для руководителя нет обязательных полей",
          text: "Руководитель сохраняет без скриншота, канала и времени, заметки к «Проиграно», заметки о повторном контакте и вопроса об ответе; причина проигрыша и сумма обязательны.",
        },
      ],
    },
  },
  {
    id: "2026-12-10-2",
    date: "2026-12-10",
    audience: "managers",
    items: {
      tr: [
        {
          title: "Ortak havuzu ekibe dağıtın",
          text: "Yönetim > Bölgeler'de Havuzu dağıt'a basın, kişileri seçin; havuzdaki açık leadler onlara rastgele ve eşit dağıtılır.",
        },
      ],
      en: [
        {
          title: "Distribute the shared pool",
          text: "In Admin > Territories press Distribute pool and pick people; open pool leads are split among them randomly and evenly.",
        },
      ],
      ar: [
        {
          title: "وزّع المجموعة المشتركة على الفريق",
          text: "في الإدارة > المناطق اضغط توزيع المجموعة واختر الأشخاص؛ تُوزَّع العملاء المحتملون المفتوحون عليهم عشوائيًا وبالتساوي.",
        },
      ],
      ru: [
        {
          title: "Распределите общий пул по команде",
          text: "В разделе «Админка» > «Регионы» нажмите «Распределить пул» и выберите людей; открытые лиды пула делятся между ними случайно и поровну.",
        },
      ],
    },
  },
  {
    id: "2026-12-10",
    date: "2026-12-10",
    items: {
      tr: [
        {
          title: "Tatile çıkın, leadler beklemesin",
          text: "Sağ üstteki adınıza tıklayıp Tatile çık'ı seçin; tarih verin ya da kendiniz kapatana kadar açık bırakın.",
        },
        {
          title: "Ortak havuzdan lead üstlenin",
          text: "Tatildeki arkadaşınıza gelen lead ortak havuza düşer ve size bildirim gelir; Üstlen'e ilk basan leadin sahibi olur.",
        },
      ],
      en: [
        {
          title: "Go on vacation, leads keep moving",
          text: "Click your name at the top right and choose Go on vacation; set a date or keep it until you turn it off.",
        },
        {
          title: "Take leads from the shared pool",
          text: "A lead meant for a colleague on vacation goes to the shared pool and you are notified; whoever presses Take first owns it.",
        },
      ],
      ar: [
        {
          title: "اخرج في إجازة دون تأخير العملاء",
          text: "اضغط اسمك أعلى اليمين واختر الخروج في إجازة؛ حدّد تاريخًا أو اتركها حتى توقفها بنفسك.",
        },
        {
          title: "استلم العملاء من المجموعة المشتركة",
          text: "العميل المحتمل لزميل في إجازة يذهب إلى المجموعة المشتركة وتصلك رسالة؛ من يضغط استلام أولًا يصبح مسؤوله.",
        },
      ],
      ru: [
        {
          title: "Уходите в отпуск, лиды не ждут",
          text: "Нажмите на своё имя справа вверху и выберите «Уйти в отпуск»; укажите дату или оставьте режим, пока сами его не выключите.",
        },
        {
          title: "Берите лиды из общего пула",
          text: "Лид для коллеги в отпуске попадает в общий пул, и вам приходит уведомление; кто первым нажмёт «Взять», тот и становится ответственным.",
        },
      ],
    },
  },
  {
    id: "2026-12-07-2",
    date: "2026-12-07",
    items: {
      tr: [
        {
          title: "Form notları korunuyor",
          text: "Formdan gelen lead'in Notlar alanını yalnızca yönetici değiştirir; kendi notunuzu İletişim kaydet ile yazın.",
        },
      ],
      en: [
        {
          title: "Form notes are protected",
          text: "Only the admin can change the Notes of a lead that came from a form; write your own note with Log contact.",
        },
      ],
      ar: [
        {
          title: "ملاحظات النموذج محمية",
          text: "المدير فقط يغيّر ملاحظات العميل المحتمل القادم من نموذج؛ اكتب ملاحظتك عبر تسجيل تواصل.",
        },
      ],
      ru: [
        {
          title: "Заметки из формы защищены",
          text: "Поле «Заметки» у лида из формы меняет только руководитель; свою заметку пишите через «Записать контакт».",
        },
      ],
    },
  },
  {
    id: "2026-12-07",
    date: "2026-12-07",
    items: {
      tr: [
        {
          title: "Sonraki adımda hatırlatma tarihi",
          text: "Planlı işi olmayan lead'de Sonraki adım sütunu otomatik hatırlatmanın tarihini gösterir; bu lead'ler artık Takipsiz görünmez.",
        },
        {
          title: "Takip tarihini not yazarak değiştirin",
          text: "Tarihe tıklayıp yenisini seçebilirsiniz, nedenini not yazmak zorunludur; o tarihe kadar başka hatırlatma gelmez.",
        },
      ],
      en: [
        {
          title: "Reminder date in Next step",
          text: "For leads without a planned task, the Next step column shows the automatic reminder date, so they no longer appear as No next step.",
        },
        {
          title: "Change follow-up dates with a note",
          text: "Click the date to pick a new one and write why; no other reminders come until that date.",
        },
      ],
      ar: [
        {
          title: "تاريخ التذكير في الخطوة التالية",
          text: "للعملاء المحتملين بلا مهمة مجدولة يعرض عمود الخطوة التالية تاريخ التذكير التلقائي، فلا يظهرون بلا متابعة.",
        },
        {
          title: "غيّر تاريخ المتابعة مع ملاحظة",
          text: "انقر التاريخ لاختيار تاريخ جديد واكتب السبب إلزاميًا؛ لن تصلك تذكيرات أخرى حتى ذلك التاريخ.",
        },
      ],
      ru: [
        {
          title: "Напоминание в столбце «Следующий шаг»",
          text: "У лида без запланированной задачи столбец «Следующий шаг» показывает дату автоматического напоминания; такие лиды больше не отображаются как «Без следующего шага».",
        },
        {
          title: "Меняйте дату контакта с заметкой",
          text: "Нажмите на дату и выберите новую, обязательно указав причину в заметке; до этой даты других напоминаний не будет.",
        },
      ],
    },
  },
  {
    id: "2026-12-03-8",
    date: "2026-12-03",
    items: {
      tr: [
        {
          title: "Sekmede lead'in adı yazar",
          text: "Lead sayfası açıkken tarayıcı sekmesinde lead'in adı görünür; açık sekmeleri kolayca ayırt edersiniz.",
        },
        {
          title: "Lead Listesi 100 satırla açılır",
          text: "Liste daha hızlı açılsın diye ilk sayfada 100 satır gelir; alttan 200 ya da 500 seçebilirsiniz.",
        },
      ],
      en: [
        {
          title: "Tabs show the lead's name",
          text: "When a lead page is open, the browser tab shows the lead's name so you can tell tabs apart.",
        },
        {
          title: "Lead List opens with 100 rows",
          text: "The list now shows 100 rows per page so it opens faster; choose 200 or 500 at the bottom.",
        },
      ],
      ar: [
        {
          title: "اسم العميل في علامة التبويب",
          text: "عند فتح صفحة العميل المحتمل يظهر اسمه في علامة تبويب المتصفح لتميّز الصفحات المفتوحة بسهولة.",
        },
        {
          title: "القائمة تفتح بـ 100 صف",
          text: "تعرض القائمة 100 صف في الصفحة لتفتح أسرع؛ يمكنك اختيار 200 أو 500 من الأسفل.",
        },
      ],
      ru: [
        {
          title: "Во вкладке видно имя лида",
          text: "Когда открыта страница лида, во вкладке браузера видно его имя, и открытые вкладки легко различать.",
        },
        {
          title: "«Список лидов» открывается со 100 строками",
          text: "Чтобы список открывался быстрее, на первой странице 100 строк; внизу можно выбрать 200 или 500.",
        },
      ],
    },
  },
  {
    id: "2026-12-03-7",
    date: "2026-12-03",
    items: {
      tr: [
        {
          title: "Kaybedilen lead'e 60. gün hatırlatması",
          text: "Kaybedildi'ye taşıdığınız lead için artık 60 gün sonra da yeniden iletişim hatırlatması gelir.",
        },
      ],
      en: [
        {
          title: "Day 60 reminder for lost leads",
          text: "You now also get a reminder to contact a lead again 60 days after it moves to Lost.",
        },
      ],
      ar: [
        {
          title: "تذكير اليوم 60 للعملاء المفقودين",
          text: "يصلك الآن أيضا تذكير بالتواصل مرة أخرى بعد 60 يوما من نقل العميل إلى «تمت الخسارة».",
        },
      ],
      ru: [
        {
          title: "Напоминание на 60-й день для проигранных",
          text: "Для лида, перенесённого в «Проиграно», теперь приходит и напоминание связаться снова через 60 дней.",
        },
      ],
    },
  },
  {
    id: "2026-12-03-6",
    date: "2026-12-03",
    items: {
      tr: [
        {
          title: "Olumsuz artık Kaybedildi demek",
          text: "Olumsuz seçince neden ve not yazın, lead Kaybedildi'ye geçer; cevap gelmediyse Dönüş bekleniyor seçin.",
        },
        {
          title: "İletişim kurulan lead geri dönmez",
          text: "İletişim kaydı olan lead Yeni lead'de kalmaz ve oraya dönmez; kayıt yanlışsa önce onu geri alın.",
        },
        {
          title: "Kaybedilen lead'ler için hatırlatma",
          text: "Kaybedildi'ye taşıdığınız lead için 3, 7, 14, 30 ve 90 gün sonra yeniden iletişim hatırlatması gelir.",
        },
      ],
      en: [
        {
          title: "Negative now means Lost",
          text: "Choose Negative with a reason and note and the lead moves to Lost; if there is no answer, choose Awaiting reply.",
        },
        {
          title: "Contacted leads do not go back",
          text: "A lead with a contact entry leaves New lead and cannot return; if the entry is wrong, undo it first.",
        },
        {
          title: "Reminders for lost leads",
          text: "You get a reminder to contact a lead again 3, 7, 14, 30 and 90 days after it moves to Lost.",
        },
      ],
      ar: [
        {
          title: "سلبي يعني الآن خسارة",
          text: "عند اختيار «سلبي» اكتب السبب وملاحظة فينتقل العميل إلى «تمت الخسارة»، وإن لم يرد فاختر «بانتظار الرد».",
        },
        {
          title: "العميل المتواصل معه لا يعود",
          text: "العميل الذي لديه سجل تواصل لا يبقى في «عميل محتمل جديد» ولا يعود إليه، وإن كان السجل خاطئا فتراجع عنه أولا.",
        },
        {
          title: "تذكير بالعملاء المفقودين",
          text: "يصلك تذكير بالتواصل مرة أخرى بعد 3 و7 و14 و30 و90 يوما من نقل العميل إلى «تمت الخسارة».",
        },
      ],
      ru: [
        {
          title: "«Отказ» теперь означает «Проиграно»",
          text: "Выбрав «Отказ», укажите причину и заметку, и лид перейдёт в «Проиграно»; если ответа нет, выберите «Ждём ответа».",
        },
        {
          title: "Лид с контактом не возвращается",
          text: "Лид с записью о контакте уходит из «Новый лид» и не может туда вернуться; если запись ошибочна, сначала отмените её.",
        },
        {
          title: "Напоминания для проигранных лидов",
          text: "Для лида, перенесённого в «Проиграно», приходят напоминания связаться снова через 3, 7, 14, 30 и 90 дней.",
        },
      ],
    },
  },
  {
    id: "2026-12-03-5",
    date: "2026-12-03",
    items: {
      tr: [
        {
          title: "Dil ve para birimi yer değiştirdi",
          text: "Dili artık üst çubukta zilin yanından, görünüm para birimini adınıza tıklayınca açılan menüden değiştirin.",
        },
      ],
      en: [
        {
          title: "Language and currency swapped places",
          text: "Change the language next to the bell in the top bar, and the display currency in the menu under your name.",
        },
      ],
      ar: [
        {
          title: "تبادل موقعي اللغة والعملة",
          text: "غيّر اللغة من الشريط العلوي بجانب الجرس، وعملة العرض من القائمة التي تظهر عند الضغط على اسمك.",
        },
      ],
      ru: [
        {
          title: "Язык и валюта поменялись местами",
          text: "Язык теперь меняется рядом с колокольчиком в верхней панели, а валюта отображения — в меню под вашим именем.",
        },
      ],
    },
  },
  {
    id: "2026-12-03-4",
    date: "2026-12-03",
    items: {
      tr: [
        {
          title: "İlgisiz artık Kaybedildi demek",
          text: "Müşteri durumunu İlgisiz yapınca pencerede not yazın; lead Kaybedildi sütununa geçer, not yazmazsanız İlgisiz kaydedilmez.",
        },
        {
          title: "Ekran görüntüsü yalnız ilk iletişimde",
          text: "Ekran görüntüsü yalnız Yeni lead'in ilk WhatsApp ya da telefon kaydında zorunlu, sonraki kayıtlarda ve aşamalarda isteğe bağlı.",
        },
      ],
      en: [
        {
          title: "Not interested now means Lost",
          text: "When you choose Not interested, write a note and the lead moves to Lost; without a note nothing is saved.",
        },
        {
          title: "Screenshot only for first contact",
          text: "A screenshot is required only for a New lead's first WhatsApp or phone contact; later contacts and stages no longer need one.",
        },
      ],
      ar: [
        {
          title: "«غير مهتم» يعني «تمت الخسارة»",
          text: "عند اختيار «غير مهتم» اكتب ملاحظة فينتقل العميل إلى «تمت الخسارة»، ومن دون ملاحظة لا يُحفظ شيء.",
        },
        {
          title: "لقطة الشاشة لأول تواصل فقط",
          text: "لقطة الشاشة إلزامية فقط لأول تواصل عبر واتساب أو الهاتف مع عميل جديد، واختيارية بعد ذلك.",
        },
      ],
      ru: [
        {
          title: "«Не заинтересован» теперь означает «Проиграно»",
          text: "Выбрав статус «Не заинтересован», напишите заметку в окне, и лид перейдёт в «Проиграно»; без заметки статус не сохранится.",
        },
        {
          title: "Скриншот только при первом контакте",
          text: "Скриншот обязателен только для первой записи WhatsApp или звонка у лида на этапе «Новый лид»; для остальных записей и этапов он необязателен.",
        },
      ],
    },
  },
  {
    id: "2026-12-03-3",
    date: "2026-12-03",
    audience: "managers",
    items: {
      tr: [
        {
          title: "Günde kaç lead geliyor",
          text: "Raporlar'ın Ekip sekmesinde toplam ve satışçı başına gelen lead'i 24 saat, 7 gün ve 30 gün için görün.",
        },
      ],
      en: [
        {
          title: "How many leads arrive daily",
          text: "The Team tab in Reports now shows leads received in total and per rep for 24 hours, 7 days and 30 days.",
        },
      ],
      ar: [
        {
          title: "كم عميلًا محتملًا يصل يوميًا",
          text: "يعرض تبويب الفريق في التقارير العملاء المحتملين الواردين إجمالًا ولكل مندوب خلال 24 ساعة و7 أيام و30 يومًا.",
        },
      ],
      ru: [
        {
          title: "Сколько лидов приходит в день",
          text: "Во вкладке «Команда» в разделе «Отчёты» видно, сколько лидов пришло всего и на каждого менеджера за 24 часа, 7 и 30 дней.",
        },
      ],
    },
  },
  {
    id: "2026-12-03-2",
    date: "2026-12-03",
    items: {
      tr: [
        {
          title: "Eski sayfa artık uyarır",
          text: 'Müşteri durumu seçerken "Sayfayı yenileyin" uyarısı çıkarsa F5\'e basıp durumu yeniden seçin.',
        },
      ],
      en: [
        {
          title: "Outdated pages now warn you",
          text: 'If you see "Refresh the page" when choosing a customer status, press F5 and choose the status again.',
        },
      ],
      ar: [
        {
          title: "الصفحة القديمة تنبّهك الآن",
          text: "إذا ظهر تنبيه «حدّث الصفحة» عند اختيار حالة العميل فاضغط F5 ثم اختر الحالة مرة أخرى.",
        },
      ],
      ru: [
        {
          title: "Устаревшая страница теперь предупреждает",
          text: "Если при выборе статуса клиента появилось «Обновите страницу», нажмите F5 и выберите статус снова.",
        },
      ],
    },
  },
  {
    id: "2026-12-03",
    date: "2026-12-03",
    items: {
      tr: [
        {
          title: "Görseller küçültülerek yüklenir",
          text: "Eklediğiniz görseller yüklenirken küçültülür, dosya uzantısı değişebilir ve lead sayfası daha hızlı açılır.",
        },
      ],
      en: [
        {
          title: "Images are shrunk on upload",
          text: "Images you add are made smaller, their file extension may change, and lead pages open faster.",
        },
      ],
      ar: [
        {
          title: "تصغير الصور عند الرفع",
          text: "تُصغَّر الصور التي تضيفها عند رفعها، وقد يتغيّر امتداد الملف، وتُفتح صفحة العميل أسرع.",
        },
      ],
      ru: [
        {
          title: "Изображения уменьшаются при загрузке",
          text: "Добавленные изображения уменьшаются при загрузке, расширение файла может измениться, а страница лида открывается быстрее.",
        },
      ],
    },
  },
  {
    id: "2026-12-02-4",
    date: "2026-12-02",
    items: {
      tr: [
        {
          title: "Tamamlanan iş lead'i taşır",
          text: "Yeni lead'de bir işi tamamladığınızda lead kendiliğinden İletişim kuruldu sütununa geçer.",
        },
        {
          title: "Uyuyan grubu kalktı",
          text: "60 gündür dokunulmayan lead'ler artık panoda normal kart olarak görünür.",
        },
      ],
      en: [
        {
          title: "A completed task moves the lead",
          text: "When you complete a task on a New lead, it moves to Contacted by itself.",
        },
        {
          title: "The Dormant group is gone",
          text: "Leads untouched for 60 days now appear as normal cards on the board.",
        },
      ],
      ar: [
        {
          title: "المهمة المكتملة تنقل العميل",
          text: "عند إكمال مهمة لعميل محتمل جديد ينتقل تلقائيًا إلى «تم التواصل».",
        },
        {
          title: "أُزيلت مجموعة «خاملة»",
          text: "العملاء الذين لم يُتابَعوا منذ 60 يومًا يظهرون الآن كبطاقات عادية في اللوحة.",
        },
      ],
      ru: [
        {
          title: "Выполненная задача переносит лид",
          text: "Когда вы выполняете задачу у лида на этапе «Новый лид», он сам переходит в «Контакт установлен».",
        },
        {
          title: "Группы «Спящие» больше нет",
          text: "Лиды без действий в течение 60 дней теперь показываются на доске обычными карточками.",
        },
      ],
    },
  },
  {
    id: "2026-12-02-3",
    date: "2026-12-02",
    items: {
      tr: [
        {
          title: "Ekler indirmeden açılır",
          text: "Ekin adına ya da küçük resmine tıklayınca görsel, PDF, Word, Excel ve metin dosyaları ekranda açılır.",
        },
      ],
      en: [
        {
          title: "View attachments without downloading",
          text: "Click an attachment's name or thumbnail to open images, PDF, Word, Excel and text files on screen.",
        },
      ],
      ar: [
        {
          title: "عرض المرفقات دون تنزيلها",
          text: "انقر اسم المرفق أو صورته المصغّرة لفتح الصور وملفات PDF وWord وExcel والنصوص على الشاشة.",
        },
      ],
      ru: [
        {
          title: "Вложения открываются без скачивания",
          text: "Нажмите на имя или миниатюру вложения, и изображения, PDF, Word, Excel и текстовые файлы откроются на экране.",
        },
      ],
    },
  },
  {
    id: "2026-12-02-2",
    date: "2026-12-02",
    items: {
      tr: [
        {
          title: "Raporlar son 30 günle açılır",
          text: "Seçtiğiniz dönem rapor değişince de kalır; bütün zamanları görmek için Tümü'nü seçin.",
        },
        {
          title: "Oranların yanında lead sayısı",
          text: "Aşama raporu ve İlk yanıt süresi, oranın yanında kaç lead'e baktığını yazar; 5'ten azsa az veri notu çıkar.",
        },
        {
          title: "Sayıya basın, liste açılsın",
          text: "İlk yanıt süresi'ndeki sayılar da lead listesini açar; sütun adına basınca tablo sıralanır.",
        },
      ],
      en: [
        {
          title: "Reports open on 30 days",
          text: "Your chosen period stays when you switch reports; pick All to see all time.",
        },
        {
          title: "Lead counts next to rates",
          text: "Stage report and First response time show how many leads a rate covers; under 5 is marked little data.",
        },
        {
          title: "Click a number, see leads",
          text: "Numbers in First response time now open the lead list too; click a column name to sort.",
        },
      ],
      ar: [
        {
          title: "التقارير تفتح على 30 يومًا",
          text: "تبقى الفترة التي تختارها عند تبديل التقرير؛ اختر الكل لعرض كل الأوقات.",
        },
        {
          title: "عدد العملاء بجانب النسب",
          text: "يعرض تقرير المراحل وزمن الاستجابة الأولى عدد العملاء بجانب النسبة؛ وأقل من 5 يظهر معها بيانات قليلة.",
        },
        {
          title: "اضغط الرقم لفتح القائمة",
          text: "أرقام زمن الاستجابة الأولى تفتح قائمة العملاء أيضًا؛ واضغط اسم العمود لترتيب الجدول.",
        },
      ],
      ru: [
        {
          title: "Отчёты открываются за последние 30 дней",
          text: "Выбранный период сохраняется и при смене отчёта; чтобы увидеть всё время, выберите «Все».",
        },
        {
          title: "Число лидов рядом с процентами",
          text: "«Отчёт по этапам» и «Время первого ответа» показывают рядом с долей, сколько лидов учтено; если меньше 5, появляется пометка «мало данных».",
        },
        {
          title: "Нажмите на число — откроется список",
          text: "Числа в отчёте «Время первого ответа» тоже открывают список лидов; нажмите на название столбца, чтобы отсортировать таблицу.",
        },
      ],
    },
  },
  {
    id: "2026-12-02",
    date: "2026-12-02",
    audience: "managers",
    items: {
      tr: [
        {
          title: "Gecikmiş işi olan lead",
          text: "Ekip karnesi artık gecikmiş işleri değil, gecikmiş işi olan lead'leri sayar; sayıya basınca o liste açılır.",
        },
      ],
      en: [
        {
          title: "Leads with overdue tasks",
          text: "The Team scorecard now counts leads with overdue tasks, not the tasks; click the number to open that list.",
        },
      ],
      ar: [
        {
          title: "عملاء لديهم مهام متأخرة",
          text: "تعدّ بطاقة الفريق الآن العملاء الذين لديهم مهام متأخرة لا المهام نفسها؛ اضغط الرقم لفتح قائمتهم.",
        },
      ],
      ru: [
        {
          title: "Лиды с просроченными задачами",
          text: "«Показатели команды» теперь считают не просроченные задачи, а лиды с ними; нажмите на число, чтобы открыть этот список.",
        },
      ],
    },
  },
  {
    id: "2026-12-01-9",
    date: "2026-12-01",
    audience: "managers",
    items: {
      tr: [
        {
          title: "Loglar ve mailler Raporlar'da",
          text: "Loglar (Hareketler) ve Mail Gönderimleri artık Raporlar'da, Kayıp kontrolü sekmesinin yanında da açılır.",
        },
      ],
      en: [
        {
          title: "Logs and sent mail in Reports",
          text: "Logs (Activity) and Sent mail now also open in Reports, next to the Loss check tab.",
        },
      ],
      ar: [
        {
          title: "السجلات والبريد في التقارير",
          text: "تُفتح السجلات (الحركات) والبريد المرسل الآن أيضًا في التقارير، بجانب تبويب فحص الخسائر.",
        },
      ],
      ru: [
        {
          title: "Журнал и письма теперь в отчётах",
          text: "«Журнал» (действия) и «Отправленные письма» теперь открываются и в разделе «Отчёты», рядом с вкладкой «Проверка проигрышей».",
        },
      ],
    },
  },
  {
    id: "2026-12-01-8",
    date: "2026-12-01",
    audience: "managers",
    items: {
      tr: [
        {
          title: "Raporlarda yeni Ekip sekmesi",
          text: "Raporlar > Ekip'te lead dağılımını, kişi başı ortalamayı, haftalık mail sayılarını ve satışçı karnesini tek sayfada görürsünüz.",
        },
      ],
      en: [
        {
          title: "New Team tab in Reports",
          text: "Reports > Team shows lead distribution, average per rep, weekly email counts and the rep scorecard on one page.",
        },
      ],
      ar: [
        {
          title: "تبويب «الفريق» الجديد في التقارير",
          text: "في التقارير > الفريق ترى توزيع العملاء المحتملين والمتوسط لكل مندوب وأعداد الرسائل الأسبوعية وبطاقة أداء المندوبين في صفحة واحدة.",
        },
      ],
      ru: [
        {
          title: "Новая вкладка «Команда» в отчётах",
          text: "В «Отчёты» > «Команда» на одной странице видны распределение лидов, среднее на менеджера, письма по неделям и показатели менеджеров.",
        },
      ],
    },
  },
  {
    id: "2026-12-01-7",
    date: "2026-12-01",
    items: {
      tr: [
        {
          title: "Sütunlar ne demek?",
          text: "Sütun adının yanındaki (i) düğmesine basınca lead'in oraya nasıl geldiği ve nereye gideceği yazar.",
        },
      ],
      en: [
        {
          title: "What do the columns mean?",
          text: "Press the (i) next to a column name to see how a lead gets there and where it goes next.",
        },
      ],
      ar: [
        {
          title: "ماذا تعني الأعمدة؟",
          text: "اضغط (i) بجانب اسم العمود لترى كيف يصل العميل المحتمل إليه وإلى أين ينتقل بعده.",
        },
      ],
      ru: [
        {
          title: "Что означают столбцы?",
          text: "Нажмите (i) рядом с названием столбца, чтобы узнать, как лид туда попадает и куда переходит дальше.",
        },
      ],
    },
  },
  {
    id: "2026-12-01-6",
    date: "2026-12-01",
    items: {
      tr: [
        {
          title: "Panoda yeni aşama adları",
          text: "Sütunlar artık Yeni lead, İletişim kuruldu, Üzerinde çalışılıyor, Sıcak lead, Kazanıldı ve Kaybedildi.",
        },
        {
          title: "İlk temas İletişim kuruldu'ya taşır",
          text: "Yeni lead'e kaydettiğiniz her temas, müşteri cevap vermese de, lead'i İletişim kuruldu sütununa taşır.",
        },
        {
          title: "İlgili müşteri Üzerinde çalışılıyor'a geçer",
          text: "Müşteri durumunu İlgili, Proje aşamasında, Fiyat toplama ya da Alıcı hazır yapınca lead Üzerinde çalışılıyor sütununa geçer.",
        },
        {
          title: "Sıcak lead teklif gönderilince",
          text: "Lead Sıcak lead sütununa teklif gönderilince geçer; Alıcı hazır lead'ler Üzerinde çalışılıyor sütununun en üstünde durur.",
        },
        {
          title: "Eski lead'ler panoda katlanır",
          text: "30 günden eski kapananlar ve 60 gündür dokunulmayan lead'ler katlanır; hepsini görmek için Eskileri göster'e basın.",
        },
        {
          title: "Sıcak etiketinin yeni adı",
          text: "Kurulumu 3 ay içinde olan lead'in etiketi ve süzgeci artık 3 ayda kurulum; Sıcak lead teklif aşamasının adıdır.",
        },
        {
          title: "Zorunlu olmayan alanlar işaretli",
          text: "Üzerinde çalışılıyor penceresinde ve dosya kutusunda zorunlu olmayan alanların yanında Zorunlu değil yazar.",
        },
      ],
      en: [
        {
          title: "New stage names on the board",
          text: "The columns are now New lead, Contacted, Working on It, Hot lead, Won and Lost.",
        },
        {
          title: "First contact moves to Contacted",
          text: "Any contact you log on a New lead moves it to Contacted, even if the customer has not replied.",
        },
        {
          title: "Interested means Working on It",
          text: "Setting the customer status to Interested, In project phase, Collecting prices or Buyer ready moves the lead to Working on It.",
        },
        {
          title: "Hot lead means proposal sent",
          text: "A lead moves to Hot lead when a proposal is sent; Buyer ready leads stay on top of Working on It.",
        },
        {
          title: "Older leads fold away",
          text: "Won and Lost older than 30 days and leads untouched for 60 days are folded; press Show older to see them all.",
        },
        {
          title: "New name for the Hot tag",
          text: "Leads installing within 3 months are now tagged and filtered as Install in 3 months; Hot lead is the proposal stage.",
        },
        {
          title: "Optional fields are marked",
          text: "In the Working on It window and the file box, fields you can skip are marked Not required.",
        },
      ],
      ar: [
        {
          title: "أسماء مراحل جديدة في اللوحة",
          text: "أصبحت الأعمدة: عميل محتمل جديد، تم التواصل، قيد العمل، عميل محتمل ساخن، تم الفوز، تمت الخسارة.",
        },
        {
          title: "أول تواصل ينقل إلى «تم التواصل»",
          text: "أي تواصل تسجّله مع عميل محتمل جديد ينقله إلى «تم التواصل» حتى لو لم يردّ العميل.",
        },
        {
          title: "العميل المهتم ينتقل إلى «قيد العمل»",
          text: "عند جعل حالة العميل «مهتم» أو «في مرحلة المشروع» أو «يجمع عروض الأسعار» أو «مشترٍ جاهز» ينتقل إلى «قيد العمل».",
        },
        {
          title: "«ساخن» يعني أن العرض أُرسل",
          text: "ينتقل العميل إلى «عميل محتمل ساخن» عند إرسال العرض؛ ويبقى «مشترٍ جاهز» في أعلى «قيد العمل».",
        },
        {
          title: "العملاء القدامى يُطوَون في اللوحة",
          text: "تُطوى الصفقات المغلقة الأقدم من 30 يومًا والعملاء غير المتابَعين منذ 60 يومًا؛ اضغط «إظهار القديمة» لرؤيتها كلها.",
        },
        {
          title: "اسم جديد لوسم «ساخن»",
          text: "العملاء الذين يركّبون خلال 3 أشهر يحملون الآن وسم «تركيب خلال 3 أشهر»؛ و«عميل محتمل ساخن» هو مرحلة العرض.",
        },
        {
          title: "الحقول الاختيارية موسومة",
          text: "في نافذة «قيد العمل» وفي مربع الملفات تظهر عبارة «غير إلزامي» بجانب الحقول التي يمكن تركها.",
        },
      ],
      ru: [
        {
          title: "Новые названия этапов на доске",
          text: "Теперь столбцы называются «Новый лид», «Контакт установлен», «В работе», «Горячий лид», «Выиграно» и «Проиграно».",
        },
        {
          title: "Первый контакт ведёт в «Контакт установлен»",
          text: "Любой контакт, записанный у лида на этапе «Новый лид», переносит его в «Контакт установлен», даже если клиент не ответил.",
        },
        {
          title: "Интерес клиента — это «В работе»",
          text: "Статус клиента «Заинтересован», «На стадии проекта», «Собирает цены» или «Готов к покупке» переводит лид в столбец «В работе».",
        },
        {
          title: "«Горячий лид» — после отправки предложения",
          text: "Лид переходит в «Горячий лид», когда отправлено предложение; лиды «Готов к покупке» стоят вверху столбца «В работе».",
        },
        {
          title: "Старые лиды на доске сворачиваются",
          text: "Закрытые больше 30 дней назад и лиды без действий 60 дней сворачиваются; чтобы увидеть все, нажмите «Показать старые».",
        },
        {
          title: "Новое название метки «Горячий»",
          text: "Метка и фильтр для лидов с установкой в течение 3 месяцев теперь называются «Установка за 3 месяца»; «Горячий лид» — это этап предложения.",
        },
        {
          title: "Необязательные поля отмечены",
          text: "В окне «В работе» и в поле для файлов рядом с необязательными полями написано «Необязательно».",
        },
      ],
    },
  },
  {
    id: "2026-12-01-5",
    date: "2026-12-01",
    items: {
      tr: [
        {
          title: "Acil uyarılar telefonunuzu çaldırsın",
          text: "Zil > Telefonda sesli acil uyarı > Aç ile ntfy uygulamasına bağlanın; yeni lead ve acil hatırlatmalar telefonunuzda sesli çalar.",
        },
      ],
      en: [
        {
          title: "Let urgent alerts ring your phone",
          text: "Bell > Loud urgent alerts on your phone > Turn On connects the ntfy app; new leads and urgent reminders ring on your phone.",
        },
      ],
      ar: [
        {
          title: "دع التنبيهات العاجلة ترن هاتفك",
          text: "من الجرس > تنبيهات عاجلة بصوت على هاتفك > تفعيل اربط تطبيق ntfy؛ فترن العملاء الجدد والتذكيرات العاجلة على هاتفك.",
        },
      ],
      ru: [
        {
          title: "Срочные оповещения звонят на телефон",
          text: "Колокольчик > «Громкие срочные оповещения на телефоне» > «Включить» подключает приложение ntfy; новые лиды и срочные напоминания звучат на телефоне.",
        },
      ],
    },
  },
  {
    id: "2026-12-01-4",
    date: "2026-12-01",
    items: {
      tr: [
        {
          title: "Yeni lead'e 2 saatte dönün",
          text: "Lead dönüş vermedikçe 2 ve 4 saat sonra, ardından 3, 7, 14, 30, 90 ve 180 gün sonra hatırlatma gelir.",
        },
        {
          title: "Tek hatırlatma, eskisi silinir",
          text: "Yeni hatırlatma gelince aynı lead'in önceki hatırlatması kutudan silinir; son 2 saatte temas ettiyseniz o hatırlatma gelmez.",
        },
        {
          title: "24 saatte yönetici bilgilendirilir",
          text: "Lead geldikten sonraki 24 saatte hiç temas kurmadıysanız yöneticiniz bildirim alır.",
        },
        {
          title: "Takip işi otomatik açılmaz",
          text: 'Temas kaydı ve Teklif aşaması artık kendiliğinden takip işi açmaz; isterseniz "Sonraki takip planla" ile kendiniz planlayın.',
        },
      ],
      en: [
        {
          title: "Reply to new leads within 2h",
          text: "Until the lead replies you get reminders at 2 and 4 hours, then on days 3, 7, 14, 30, 90 and 180.",
        },
        {
          title: "One reminder, the old one goes",
          text: "A new reminder removes the lead's previous one from your inbox; if you made contact in the last 2 hours it is skipped.",
        },
        {
          title: "Manager notified at 24 hours",
          text: "If you have not contacted a lead within 24 hours of its arrival, your manager is notified.",
        },
        {
          title: "No automatic follow-up tasks",
          text: 'Logging a contact or reaching Proposal no longer creates a follow-up task; use "Schedule a follow-up" if needed.',
        },
      ],
      ar: [
        {
          title: "ردّ على العميل الجديد خلال ساعتين",
          text: "ما دام العميل لم يرد يصلك تذكير بعد ساعتين وأربع ساعات، ثم في الأيام 3 و7 و14 و30 و90 و180.",
        },
        {
          title: "تذكير واحد ويُحذف السابق",
          text: "عند وصول تذكير جديد يُحذف التذكير السابق للعميل نفسه؛ وإن تواصلت خلال آخر ساعتين لا يصلك ذلك التذكير.",
        },
        {
          title: "إبلاغ المدير بعد 24 ساعة",
          text: "إذا لم تتواصل مع العميل خلال 24 ساعة من وصوله يُبلَّغ مديرك.",
        },
        {
          title: "لا مهام متابعة تلقائية",
          text: "لم يعد تسجيل التواصل أو مرحلة العرض ينشئ مهمة متابعة تلقائيًا؛ استخدم «جدولة المتابعة التالية» عند الحاجة.",
        },
      ],
      ru: [
        {
          title: "Ответьте новому лиду за 2 часа",
          text: "Пока лид не ответил, напоминания приходят через 2 и 4 часа, затем через 3, 7, 14, 30, 90 и 180 дней.",
        },
        {
          title: "Одно напоминание, старое удаляется",
          text: "Новое напоминание удаляет предыдущее по тому же лиду; если вы связывались с ним за последние 2 часа, напоминание не придёт.",
        },
        {
          title: "Через 24 часа узнаёт руководитель",
          text: "Если за 24 часа после поступления лида вы ни разу с ним не связались, ваш руководитель получит уведомление.",
        },
        {
          title: "Повторный контакт не создаётся автоматически",
          text: "Запись контакта и этап «Предложение» больше не создают задачу повторного контакта; при необходимости нажмите «Запланировать повторный контакт».",
        },
      ],
    },
  },
  {
    // "-3": aynı gün başka notlar da var (raporlar, kayıp notu); birleşirken bu en üstte kalır.
    id: "2026-12-01-3",
    date: "2026-12-01",
    items: {
      tr: [
        {
          title: "Aynı kişiye ikinci lead açılmaz",
          text: 'Yeni lead\'in e-postası ya da telefonu kayıtlıysa lead açılmaz, "Mevcut lead\'i aç" çıkar; kapanmış lead için "Yine de yeni lead aç" seçilebilir.',
        },
      ],
      en: [
        {
          title: "No second lead for one person",
          text: 'If the email or phone already has a lead, you get "Open existing lead"; a closed lead offers "Create a new lead anyway".',
        },
      ],
      ar: [
        {
          title: "لا عميل محتمل ثانٍ للشخص نفسه",
          text: 'إذا كان البريد أو الهاتف مسجلًا لا يُنشأ عميل جديد ويظهر "فتح العميل المحتمل الحالي"؛ وللعميل المغلق اختر "إنشاء عميل محتمل جديد رغم ذلك".',
        },
      ],
      ru: [
        {
          title: "Нет второго лида на человека",
          text: "Если почта или телефон уже есть, лид не создаётся, а появляется «Открыть существующий лид»; для закрытого есть «Всё равно создать новый лид».",
        },
      ],
    },
  },
  {
    id: "2026-12-01-2",
    date: "2026-12-01",
    items: {
      tr: [
        {
          title: "Eski form lead'leri listede",
          text: "Plate Padel ve Padel Court tablosundaki eski lead'ler bildirim gelmeden listenize eklenir; aynı kişi için ikinci lead açılmaz.",
        },
      ],
      en: [
        {
          title: "Older form leads in your list",
          text: "Older leads from the Plate Padel and Padel Court sheets are added to your list without notifications; no second lead per person.",
        },
      ],
      ar: [
        {
          title: "عملاء النماذج القدامى في قائمتك",
          text: "تُضاف العملاء القدامى من جدولي Plate Padel وPadel Court إلى قائمتك دون إشعارات، ولا يُفتح عميل ثانٍ للشخص نفسه.",
        },
      ],
      ru: [
        {
          title: "Старые лиды из форм в списке",
          text: "Старые лиды из таблиц Plate Padel и Padel Court добавляются в ваш список без уведомлений; второй лид на одного человека не создаётся.",
        },
      ],
    },
  },
  {
    id: "2026-12-01",
    date: "2026-12-01",
    items: {
      tr: [
        {
          title: "Kayıp için açıklama zorunlu",
          text: "Kaybedildi seçerken nedenin yanında ne olduğunu kısaca yazmanız gerekir; açıklama olmadan kaydedilmez.",
        },
        {
          title: "İlk yanıt süreniz Raporlar'da",
          text: "Raporlar > İlk yanıt süresi, yeni lead'e ne kadar sürede döndüğünüzü ve 24 saatte dönme oranınızı gösterir.",
        },
      ],
      en: [
        {
          title: "Lost needs an explanation",
          text: "When you choose Lost, briefly write what happened next to the reason; it cannot be saved without it.",
        },
        {
          title: "Your first response time in Reports",
          text: "Reports > First response time shows how fast you respond to new leads and your 24-hour response rate.",
        },
      ],
      ar: [
        {
          title: "الخسارة تتطلب توضيحًا",
          text: "عند اختيار «تمت الخسارة» اكتب باختصار ما حدث بجانب السبب؛ لا يُحفظ دون توضيح.",
        },
        {
          title: "زمن استجابتك الأولى في التقارير",
          text: "التقارير > زمن الاستجابة الأولى يعرض مدى سرعة ردك على العملاء الجدد ونسبة ردك خلال 24 ساعة.",
        },
      ],
      ru: [
        {
          title: "Для проигрыша нужно пояснение",
          text: "Выбирая «Проиграно», кратко опишите рядом с причиной, что произошло; без пояснения сохранить нельзя.",
        },
        {
          title: "Ваше время первого ответа в отчётах",
          text: "«Отчёты» > «Время первого ответа» показывает, как быстро вы отвечаете новым лидам, и вашу долю ответов за 24 часа.",
        },
      ],
    },
  },
  {
    id: "2026-11-30",
    date: "2026-11-30",
    items: {
      tr: [
        {
          title: "Dokunulmayan lead uyarısı",
          text: "Hiç temas etmediğiniz yeni lead için 48 saat sonra uyarı gelir; 72 saatte yöneticiye de bildirilir.",
        },
        {
          title: "Geciken görevler yöneticiye bildirilir",
          text: "Vadesinden 48 saat sonra hâlâ yapılmayan görev yöneticiye bildirilir; görevi ertelerseniz süre yeniden başlar.",
        },
        {
          title: "Uyarılar kendiliğinden kapanır",
          text: "Görevi tamamladığınızda ya da lead'e temas ettiğinizde ilgili okunmamış uyarılar okundu sayılır.",
        },
      ],
      en: [
        {
          title: "Untouched lead alert",
          text: "If you have not contacted a new lead within 48 hours you get an alert; at 72 hours your manager is notified too.",
        },
        {
          title: "Overdue tasks reach your manager",
          text: "A task still not done 48 hours after its due time is reported to your manager; postponing it restarts the clock.",
        },
        {
          title: "Alerts close by themselves",
          text: "When you complete the task or contact the lead, the related unread alerts are marked as read.",
        },
      ],
      ar: [
        {
          title: "تنبيه العميل المحتمل دون تواصل",
          text: "إذا لم تتواصل مع عميل محتمل جديد خلال 48 ساعة يصلك تنبيه؛ وبعد 72 ساعة يُبلَّغ مديرك أيضًا.",
        },
        {
          title: "المهام المتأخرة تصل إلى مديرك",
          text: "المهمة التي لم تُنجز بعد 48 ساعة من موعدها تُبلَّغ إلى مديرك؛ وتأجيلها يعيد بدء المدة.",
        },
        {
          title: "التنبيهات تُغلق تلقائيًا",
          text: "عند إنجاز المهمة أو التواصل مع العميل المحتمل تُعلَّم التنبيهات غير المقروءة المرتبطة بها كمقروءة.",
        },
      ],
      ru: [
        {
          title: "Предупреждение о нетронутом лиде",
          text: "Если вы не связались с новым лидом за 48 часов, придёт предупреждение; через 72 часа узнает и руководитель.",
        },
        {
          title: "О просроченных задачах узнаёт руководитель",
          text: "Если задача не выполнена через 48 часов после срока, об этом сообщается руководителю; перенос задачи запускает отсчёт заново.",
        },
        {
          title: "Уведомления закрываются сами",
          text: "Когда вы выполняете задачу или связываетесь с лидом, связанные непрочитанные уведомления отмечаются прочитанными.",
        },
      ],
    },
  },
  {
    id: "2026-11-27-2",
    date: "2026-11-27",
    items: {
      tr: [
        {
          title: "İşlemleriniz kayıt altında",
          text: "CRM'de yaptığınız her işlem, giriş dahil, adınız ve saatiyle kaydedilir; kayıtlar silinemez ve değiştirilemez.",
        },
      ],
      en: [
        {
          title: "Your actions are recorded",
          text: "Every action you take in the CRM, sign-ins included, is recorded with your name and time; records cannot be deleted or changed.",
        },
      ],
      ar: [
        {
          title: "إجراءاتك مسجّلة",
          text: "كل إجراء تقوم به في النظام، بما في ذلك تسجيل الدخول، يُسجَّل باسمك ووقته؛ ولا يمكن حذف السجلات أو تعديلها.",
        },
      ],
      ru: [
        {
          title: "Ваши действия записываются",
          text: "Каждое ваше действие в CRM, включая входы, записывается с вашим именем и временем; записи нельзя удалить или изменить.",
        },
      ],
    },
  },
  {
    id: "2026-11-27",
    date: "2026-11-27",
    items: {
      tr: [
        {
          title: "UnixPadelST'ye gitmek için ülke gerekli",
          text: "Nitelikli lead UnixPadelST müşteri listesine ancak ülkesi girilmişse gider; ülkeyi girdiğinizde birkaç dakika içinde orada görünür.",
        },
      ],
      en: [
        {
          title: "UnixPadelST needs the lead's country",
          text: "A qualified lead goes to the UnixPadelST customer list only once it has a country; add it and it appears within minutes.",
        },
      ],
      ar: [
        {
          title: "الدولة مطلوبة للإرسال إلى UnixPadelST",
          text: "العميل المؤهل يُضاف إلى قائمة عملاء UnixPadelST فقط بعد إدخال دولته؛ أدخلها وسيظهر خلال دقائق.",
        },
      ],
      ru: [
        {
          title: "Для UnixPadelST нужна страна",
          text: "Квалифицированный лид попадает в список клиентов UnixPadelST, только если указана страна; после её ввода он появится там через несколько минут.",
        },
      ],
    },
  },
  {
    id: "2026-11-26-2",
    date: "2026-11-26",
    items: {
      tr: [
        {
          title: "Web formunda doğru ülke ve telefon",
          text: "Web sitesinden gelen lead'lerde ülke ve telefon artık müşterinin formda yazdığı ülkeye göre kaydediliyor.",
        },
      ],
      en: [
        {
          title: "Correct country and phone from website",
          text: "Website leads now get their country and phone from the country the customer wrote on the form.",
        },
      ],
      ar: [
        {
          title: "دولة وهاتف صحيحان من الموقع",
          text: "العملاء المحتملون من الموقع يُسجَّل لهم الآن الدولة والهاتف حسب الدولة التي كتبها العميل في النموذج.",
        },
      ],
      ru: [
        {
          title: "Верные страна и телефон с сайта",
          text: "У лидов с сайта страна и телефон теперь записываются по стране, которую клиент указал в форме.",
        },
      ],
    },
  },
  {
    id: "2026-11-26",
    date: "2026-11-26",
    items: {
      tr: [
        {
          title: "Bütün ülkeler listede",
          text: "Ülke seçerken ve filtrelerken artık dünyadaki bütün ülkeler listede çıkar.",
        },
      ],
      en: [
        {
          title: "Every country is listed",
          text: "When you pick or filter by country, every country in the world now appears in the list.",
        },
      ],
      ar: [
        {
          title: "كل الدول في القائمة",
          text: "عند اختيار الدولة أو التصفية بها تظهر الآن كل دول العالم في القائمة.",
        },
      ],
      ru: [
        {
          title: "В списке все страны",
          text: "При выборе страны и в фильтрах теперь доступны все страны мира.",
        },
      ],
    },
  },
  {
    id: "2026-11-25-3",
    date: "2026-11-25",
    items: {
      tr: [
        {
          title: "Yapılacak işi düzenleyin",
          text: "Açık bir işin türünü, konusunu, tarihini ya da notunu kalem simgesiyle değiştirin; silip yeniden eklemeniz gerekmez.",
        },
      ],
      en: [
        {
          title: "Edit your open tasks",
          text: "Change an open task's type, subject, date or note with the pencil icon; no need to delete and add it again.",
        },
      ],
      ar: [
        {
          title: "عدّل مهامك المفتوحة",
          text: "غيّر نوع المهمة المفتوحة أو موضوعها أو تاريخها أو ملاحظتها برمز القلم، دون حذفها وإضافتها من جديد.",
        },
      ],
      ru: [
        {
          title: "Редактируйте открытые задачи",
          text: "Меняйте тип, тему, дату или заметку открытой задачи значком карандаша; удалять и добавлять её заново не нужно.",
        },
      ],
    },
  },
  {
    id: "2026-11-25-2",
    date: "2026-11-25",
    items: {
      tr: [
        {
          title: "Nitelikli lead UnixPadelST'de müşteri olur",
          text: "Lead Nitelikli, Teklif gönderildi ya da Kazanıldı olunca en geç 15 dakika içinde UnixPadelST müşteri listenizde görünür.",
        },
      ],
      en: [
        {
          title: "Qualified leads become UnixPadelST customers",
          text: "When a lead reaches Qualified, Proposal sent or Won, it appears in your UnixPadelST customer list within 15 minutes.",
        },
      ],
      ar: [
        {
          title: "العميل المؤهل يظهر في UnixPadelST",
          text: "عندما يصبح العميل مؤهلاً أو أُرسل له عرض أو تم الفوز به، يظهر في قائمة عملائك في UnixPadelST خلال 15 دقيقة.",
        },
      ],
      ru: [
        {
          title: "Квалифицированный лид становится клиентом UnixPadelST",
          text: "Когда лид переходит в «Квалифицирован», «Предложение отправлено» или «Выиграно», он появляется в вашем списке клиентов UnixPadelST не позже чем через 15 минут.",
        },
      ],
    },
  },
  {
    id: "2026-11-25",
    date: "2026-11-25",
    items: {
      tr: [
        {
          title: "Görüşme notu artık isteğe bağlı",
          text: "İletişim kaydederken not yazmadan da kaydedebilirsiniz; önemli bir ayrıntı varsa yine not eklemenizi öneririz.",
        },
      ],
      en: [
        {
          title: "Contact note is now optional",
          text: "You can save a contact without writing a note; we still recommend adding one when there is an important detail.",
        },
      ],
      ar: [
        {
          title: "ملاحظة التواصل أصبحت اختيارية",
          text: "يمكنك حفظ التواصل دون كتابة ملاحظة؛ ونوصي بإضافتها عند وجود تفصيل مهم.",
        },
      ],
      ru: [
        {
          title: "Заметка о разговоре теперь необязательна",
          text: "Контакт можно сохранить без заметки; если есть важная деталь, всё же советуем её записать.",
        },
      ],
    },
  },
  {
    id: "2026-11-24-4",
    date: "2026-11-24",
    items: {
      tr: [
        {
          title: "Lead'leri yalnız yönetici siler",
          text: "Çift ya da yanlış bir lead görürseniz yöneticiye söyleyin; silmeyi ve geri almayı yalnız yönetici yapar.",
        },
      ],
      en: [
        {
          title: "Only the admin deletes leads",
          text: "Report duplicate or wrong leads to the admin; only the admin can delete or restore them.",
        },
      ],
      ar: [
        {
          title: "الحذف للمدير فقط",
          text: "أبلغ المدير عن أي عميل مكرر أو خاطئ؛ المدير وحده يحذفه أو يستعيده.",
        },
      ],
      ru: [
        {
          title: "Лиды удаляет только руководитель",
          text: "Если видите дубль или ошибочный лид, сообщите руководителю; удалять и восстанавливать лиды может только он.",
        },
      ],
    },
  },
  {
    id: "2026-11-24-3",
    date: "2026-11-24",
    items: {
      tr: [
        {
          title: "WhatsApp ve telefonda ekran görüntüsü zorunlu",
          text: "WhatsApp ve telefon kayıtlarına ve son aşamalara geçerken ekran görüntüsü ekleyin (Win+Shift+S, sonra Ctrl+V).",
        },
        {
          title: "Hızlı kayıt pencere açar",
          text: "WhatsApp ve aramadan sonraki hızlı kayıt düğmesi artık görüntü ekleyebileceğiniz kayıt penceresini açar.",
        },
      ],
      en: [
        {
          title: "Screenshot required for WhatsApp and calls",
          text: "Add a screenshot to WhatsApp and phone records and when moving to later stages (Win+Shift+S, then Ctrl+V).",
        },
        {
          title: "Quick log opens the window",
          text: "The quick log button after WhatsApp or a call now opens the Log contact window for the screenshot.",
        },
      ],
      ar: [
        {
          title: "لقطة الشاشة إلزامية لواتساب والهاتف",
          text: "أضف لقطة شاشة لسجلات واتساب والهاتف وعند النقل إلى المراحل المتقدمة (Win+Shift+S ثم Ctrl+V).",
        },
        {
          title: "التسجيل السريع يفتح النافذة",
          text: "زر التسجيل السريع بعد واتساب أو الاتصال يفتح الآن نافذة «تسجيل تواصل» لإضافة اللقطة.",
        },
      ],
      ru: [
        {
          title: "Скриншот обязателен для WhatsApp и звонков",
          text: "Добавляйте скриншот к записям WhatsApp и звонков и при переходе на последние этапы (Win+Shift+S, затем Ctrl+V).",
        },
        {
          title: "Быстрая запись открывает окно",
          text: "Кнопка быстрой записи после WhatsApp или звонка теперь открывает окно «Записать контакт», куда можно добавить скриншот.",
        },
      ],
    },
  },
  {
    id: "2026-11-24-2",
    date: "2026-11-24",
    items: {
      tr: [
        {
          title: "Ortak havuz herkese açık",
          text: "Ortak havuzdaki lead'leri herkes görür; aşamasını değiştirir ya da kayıt girerseniz lead size geçer.",
        },
      ],
      en: [
        {
          title: "Shared pool visible to everyone",
          text: "Everyone sees shared pool leads; change the stage or log a contact to make one yours.",
        },
      ],
      ar: [
        {
          title: "المجموعة المشتركة مرئية للجميع",
          text: "يرى الجميع عملاء المجموعة المشتركة؛ غيّر المرحلة أو سجّل تواصلًا لينتقل العميل إليك.",
        },
      ],
      ru: [
        {
          title: "Общий пул виден всем",
          text: "Лиды общего пула видят все; если вы смените этап или запишете контакт, лид перейдёт к вам.",
        },
      ],
    },
  },
  {
    id: "2026-11-24",
    date: "2026-11-24",
    items: {
      tr: [
        {
          title: "Aşama değişirken iletişim sorusu",
          text: "Kaydı olmayan bir lead'i ilerletirken pencere müşteriye nereden ve ne zaman ulaştığınızı sorar.",
        },
        {
          title: '"Dönüş alındı mı?" sorusu',
          text: 'İletişim kaydında Evet ya da Hayır seçin; Evet, aşamayı "İletişim kuruldu" yapar.',
        },
        {
          title: '"Kayıt yok (eski)" durumu',
          text: 'Kaydı eksik eski lead\'lerde "İletişim kaydet" ile kaydı girince durum "Ulaşıldı" olur.',
        },
      ],
      en: [
        {
          title: "Contact details when changing stage",
          text: "Moving a lead with no contact record forward now asks how and when you reached the customer.",
        },
        {
          title: '"Did the customer reply?" question',
          text: 'Pick Yes or No when logging a contact; Yes moves the stage to "Contacted".',
        },
        {
          title: '"No record (legacy)" status',
          text: 'For older leads with no record, enter one with "Log contact" and the status becomes "Reached".',
        },
      ],
      ar: [
        {
          title: "بيانات التواصل عند تغيير المرحلة",
          text: "عند تقديم عميل بلا سجل تواصل تسألك النافذة عن قناة التواصل ووقته.",
        },
        {
          title: "سؤال «هل ردّ العميل؟»",
          text: "اختر «نعم» أو «لا» عند تسجيل التواصل؛ و«نعم» تنقل المرحلة إلى «تم التواصل».",
        },
        {
          title: "حالة «لا سجل (قديم)»",
          text: "للعملاء القدامى بلا سجل، أدخل السجل عبر «تسجيل تواصل» فتصبح الحالة «تم التواصل».",
        },
      ],
      ru: [
        {
          title: "Вопрос о контакте при смене этапа",
          text: "Когда вы продвигаете лид без записей о контакте, окно спрашивает, как и когда вы связались с клиентом.",
        },
        {
          title: "Вопрос «Клиент ответил?»",
          text: "При записи контакта выберите «Да» или «Нет»; «Да» переводит этап в «Контакт установлен».",
        },
        {
          title: "Статус «Нет записи (старый лид)»",
          text: "У старых лидов без записи внесите её через «Записать контакт», и статус станет «Связались».",
        },
      ],
    },
  },
  {
    id: "2026-11-23-2",
    date: "2026-11-23",
    items: {
      tr: [
        {
          title: "Daha fazla bildirim",
          text: "Zil artık yeni lead'iniz, tekrar gelen form, saati gelen iş ve bekleyen sıcak lead için de çalar.",
        },
        {
          title: "Program kapalıyken de bildirim",
          text: 'Zile tıklayıp "Bu Cihazda Aç"a basın ve izin verin; iPhone\'da önce ana ekrana ekleyin.',
        },
      ],
      en: [
        {
          title: "More notifications",
          text: "The bell now also rings for new leads, repeat forms, due tasks and waiting hot leads.",
        },
        {
          title: "Notifications when the app is closed",
          text: 'Click the bell, press "Turn On Here" and allow it; on iPhone, add the app to the home screen first.',
        },
      ],
      ar: [
        {
          title: "إشعارات أكثر",
          text: "يرنّ الجرس الآن أيضًا للعملاء الجدد والنماذج المكررة والمهام المستحقة والعملاء الساخنين المنتظرين.",
        },
        {
          title: "إشعارات والبرنامج مغلق",
          text: "انقر الجرس ثم «تفعيل على هذا الجهاز» واسمح بالإشعارات؛ وعلى iPhone أضف البرنامج للشاشة الرئيسية أولًا.",
        },
      ],
      ru: [
        {
          title: "Больше уведомлений",
          text: "Колокольчик теперь звонит и при новом лиде, повторной форме, наступлении срока задачи и ожидающем горячем лиде.",
        },
        {
          title: "Уведомления при закрытой программе",
          text: "Нажмите на колокольчик, затем «Включить здесь» и разрешите уведомления; на iPhone сначала добавьте программу на главный экран.",
        },
      ],
    },
  },
  {
    id: "2026-11-23",
    date: "2026-11-23",
    items: {
      tr: [
        {
          title: "Yeni yazı tipi",
          text: "Yazı tipi değişti; İ harfi, ₺ işareti ve tutarlar daha düzgün görünür.",
        },
        {
          title: "Sütun gizleme başlıkta",
          text: "Sütunu gizlemek için başlıktaki göz simgesine tıklayın.",
        },
      ],
      en: [
        {
          title: "New typeface",
          text: "The new typeface shows İ, ₺ and amounts more neatly.",
        },
        {
          title: "Hide-column button in the header",
          text: "To hide a column, click the eye icon in its header.",
        },
      ],
      ar: [
        {
          title: "خط جديد",
          text: "الخط الجديد يعرض الحرف İ وعلامة ₺ والمبالغ بشكل أوضح.",
        },
        {
          title: "زر إخفاء العمود في الرأس",
          text: "لإخفاء عمود انقر رمز العين في رأسه.",
        },
      ],
      ru: [
        {
          title: "Новый шрифт",
          text: "Шрифт изменился; буква İ, знак ₺ и суммы выглядят аккуратнее.",
        },
        {
          title: "Скрытие столбца в заголовке",
          text: "Чтобы скрыть столбец, нажмите на значок глаза в его заголовке.",
        },
      ],
    },
  },
  {
    id: "2026-11-20",
    date: "2026-11-20",
    items: {
      tr: [
        {
          title: "Özet rapor yeniden görünüyor",
          text: '"Özet Rapor" düğmesi Raporlar sayfasının üstünde yeniden görünüyor.',
        },
        {
          title: "Bağlantı koptuğunda lead sayfası",
          text: 'Bağlantı koparsa lead sayfası "Tekrar Dene" düğmesi gösterir.',
        },
        {
          title: "Program Bugün sayfasıyla açılır",
          text: "Program gecikmiş ve bugünkü işlerinizi gösteren Bugün sayfasıyla açılır.",
        },
        {
          title: "Lead listesi sadeleşti",
          text: 'Ulaşım, Teklif ve Form cevapları tek "Özet" sütununda; açmak için başlıktaki oka basın.',
        },
        {
          title: "Satırlarda daha az düğme",
          text: "Ara, E-posta ve WhatsApp artık simge; adını görmek için üzerine gelin.",
        },
        {
          title: "Yana kaydırırken arama yerinde kalır",
          text: "Listeyi sağa kaydırınca arama kutusu ve süzgeçler ekranda kalır.",
        },
      ],
      en: [
        {
          title: "Summary report is back",
          text: 'The "Summary Report" button is back at the top of the Reports page.',
        },
        {
          title: "Lead page when the connection drops",
          text: 'If the connection drops, the lead page shows a "Retry" button.',
        },
        {
          title: "The app opens on Today",
          text: "The app opens on Today, showing overdue and today's tasks.",
        },
        {
          title: "A simpler lead list",
          text: 'Reach, Proposal and Form answers sit in one "Summary" column; tap the header arrow to open them.',
        },
        {
          title: "Fewer buttons in each row",
          text: "Call, Email and WhatsApp are now icons; hover to see the name.",
        },
        {
          title: "Search stays put when scrolling sideways",
          text: "When you scroll the list sideways, search and filters stay on screen.",
        },
      ],
      ar: [
        {
          title: "التقرير الملخّص ظاهر من جديد",
          text: 'زر "التقرير الملخّص" ظاهر من جديد أعلى صفحة التقارير.',
        },
        {
          title: "صفحة العميل عند انقطاع الاتصال",
          text: 'إذا انقطع الاتصال تعرض صفحة العميل زر "إعادة المحاولة".',
        },
        {
          title: "يبدأ البرنامج بصفحة اليوم",
          text: "يفتح البرنامج على صفحة اليوم بالمهام المتأخرة ومهام اليوم.",
        },
        {
          title: "قائمة عملاء أبسط",
          text: 'التواصل وعرض السعر وإجابات النموذج في عمود "ملخص"؛ اضغط سهم العنوان لفتحها.',
        },
        {
          title: "أزرار أقل في كل صف",
          text: "الاتصال والبريد وواتساب أصبحت أيقونات؛ مرّر المؤشر لرؤية الاسم.",
        },
        {
          title: "البحث يبقى ظاهرًا عند التمرير",
          text: "عند تمرير القائمة جانبيًا يبقى البحث والتصفية ظاهرين.",
        },
      ],
      ru: [
        {
          title: "Сводный отчёт снова на месте",
          text: "Кнопка «Сводный отчёт» снова видна вверху страницы «Отчёты».",
        },
        {
          title: "Страница лида при обрыве связи",
          text: "Если связь оборвётся, на странице лида появится кнопка «Повторить».",
        },
        {
          title: "Программа открывается на «Сегодня»",
          text: "Программа открывается на странице «Сегодня» с просроченными и сегодняшними задачами.",
        },
        {
          title: "Список лидов стал проще",
          text: "Контакт, предложение и ответы формы собраны в одном столбце «Сводка»; чтобы раскрыть их, нажмите стрелку в заголовке.",
        },
        {
          title: "Меньше кнопок в строках",
          text: "«Позвонить», «Почта» и WhatsApp теперь значки; наведите курсор, чтобы увидеть название.",
        },
        {
          title: "Поиск не уезжает при прокрутке",
          text: "Когда вы прокручиваете список вправо, строка поиска и фильтры остаются на экране.",
        },
      ],
    },
  },
  {
    id: "2026-11-19-2",
    date: "2026-11-19",
    items: {
      tr: [
        {
          title: "Telefonda rahat kullanım",
          text: "Program telefona uyar; sayfalar ekranın altındaki menüdedir.",
        },
        {
          title: "Telefonda arama",
          text: "Üstteki büyütece dokunup ad, telefon ya da firma yazın.",
        },
        {
          title: "Lead listesi telefonda kartlar",
          text: 'Telefonda her lead bir kart; Ara, WhatsApp ve "İletişim kaydet" karttan çalışır.',
        },
        {
          title: "Kartı aşamaya taşı",
          text: "Panoda kartın altındaki ↔ düğmesiyle yeni aşamayı seçin.",
        },
      ],
      en: [
        {
          title: "Works on your phone",
          text: "The app fits phone screens, with the pages in a menu at the bottom.",
        },
        {
          title: "Search on your phone",
          text: "Tap the magnifier at the top and type a name, phone or company.",
        },
        {
          title: "Leads as cards on your phone",
          text: 'On a phone each lead is a card with Call, WhatsApp and "Log contact" on it.',
        },
        {
          title: "Move a card to a stage",
          text: "On the Board, tap ↔ on a card and pick the new stage.",
        },
      ],
      ar: [
        {
          title: "يعمل على هاتفك",
          text: "البرنامج مناسب لشاشة الهاتف، والصفحات في القائمة أسفل الشاشة.",
        },
        {
          title: "البحث على الهاتف",
          text: "اضغط العدسة في الأعلى واكتب اسمًا أو رقم هاتف أو شركة.",
        },
        {
          title: "العملاء كبطاقات على الهاتف",
          text: "على الهاتف كل عميل بطاقة فيها أزرار الاتصال وواتساب وتسجيل التواصل.",
        },
        {
          title: "نقل البطاقة إلى مرحلة",
          text: "في اللوحة اضغط ↔ على البطاقة واختر المرحلة الجديدة.",
        },
      ],
      ru: [
        {
          title: "Удобно на телефоне",
          text: "Программа подстраивается под телефон; страницы находятся в меню внизу экрана.",
        },
        {
          title: "Поиск на телефоне",
          text: "Нажмите на лупу вверху и введите имя, телефон или компанию.",
        },
        {
          title: "Лиды карточками на телефоне",
          text: "На телефоне каждый лид — карточка, и «Позвонить», WhatsApp и «Записать контакт» работают прямо с неё.",
        },
        {
          title: "Перенос карточки на этап",
          text: "На доске нажмите ↔ внизу карточки и выберите новый этап.",
        },
      ],
    },
  },
  {
    id: "2026-11-19",
    date: "2026-11-19",
    items: {
      tr: [
        {
          title: "Ürünler tek sütunda",
          text: '"Ürünler" sütunu istenen ürünleri adetleriyle gösterir; hepsini görmek için "+1" üzerine gelin.',
        },
        {
          title: "Ürün nasıl eklenir",
          text: "Ürünler hücresine tıklayın, ürünü işaretleyip adedi ayarlayın ve Kaydet'e basın.",
        },
        {
          title: "Bütün ürünler seçilebilir",
          text: "Listede artık şirketin bütün ürünleri var.",
        },
        {
          title: 'Eski "Kapatma" işaretleri',
          text: 'Eski "Kapatma" işaretleri "Padel Court Cover" oldu; müşteriyle konuşunca doğru ürünü seçin.',
        },
        {
          title: "Telefon tek yerde",
          text: "Numara, WhatsApp ve Ara düğmeleri adın yanında tek hücrede.",
        },
        {
          title: "Dönüşler kanalın içinde",
          text: 'Müşteri döndüyse kanal hücresinde "dönüş" ve tarih yazar.',
        },
      ],
      en: [
        {
          title: "Products in one column",
          text: 'The "Products" column shows products with quantities; hover over "+1" to see them all.',
        },
        {
          title: "How to add a product",
          text: "Click the Products cell, tick the product, set the quantity and press Save.",
        },
        {
          title: "Every product can be chosen",
          text: "All company products are now in the list.",
        },
        {
          title: 'Old "Cover" ticks',
          text: 'Old "Cover" ticks became "Padel Court Cover"; pick the right product after talking to the customer.',
        },
        {
          title: "Phone in one place",
          text: "Number, WhatsApp and Call sit in one cell next to the name.",
        },
        {
          title: "Replies inside the channel",
          text: 'If the customer replied, the channel cell shows "reply" and the date.',
        },
      ],
      ar: [
        {
          title: "المنتجات في عمود واحد",
          text: "عمود «المنتجات» يعرض المنتجات بكمياتها؛ مرّر الفأرة فوق «+1» لرؤيتها كلها.",
        },
        {
          title: "كيف تضيف منتجًا",
          text: "انقر خلية المنتجات، وحدّد المنتج واضبط الكمية، ثم اضغط حفظ.",
        },
        {
          title: "كل المنتجات متاحة",
          text: "كل منتجات الشركة في القائمة الآن.",
        },
        {
          title: "علامات «التغطية» القديمة",
          text: "علامات «تغطية» القديمة أصبحت «Padel Court Cover»؛ اختر المنتج الصحيح بعد الحديث مع العميل.",
        },
        {
          title: "الهاتف في مكان واحد",
          text: "الرقم وزرّا واتساب والاتصال في خلية واحدة بجانب الاسم.",
        },
        {
          title: "الردود داخل القناة",
          text: "إذا ردّ العميل تظهر «رد» والتاريخ في خلية القناة.",
        },
      ],
      ru: [
        {
          title: "Товары в одном столбце",
          text: "Столбец «Товары» показывает нужные товары с количеством; чтобы увидеть все, наведите курсор на «+1».",
        },
        {
          title: "Как добавить товар",
          text: "Нажмите на ячейку «Товары», отметьте товар, укажите количество и нажмите «Сохранить».",
        },
        {
          title: "Можно выбрать любой товар",
          text: "Теперь в списке есть все товары компании.",
        },
        {
          title: "Старые отметки «Cover»",
          text: "Старые отметки «Cover» стали «Padel Court Cover»; после разговора с клиентом выберите нужный товар.",
        },
        {
          title: "Телефон в одном месте",
          text: "Номер и кнопки WhatsApp и «Позвонить» находятся в одной ячейке рядом с именем.",
        },
        {
          title: "Ответы в ячейке канала",
          text: "Если клиент ответил, в ячейке канала написано «ответ» и дата.",
        },
      ],
    },
  },
];

export const LATEST_WHATS_NEW = WHATS_NEW[0]?.id ?? null;

/** İzleyenin göreceği notlar: `managers` notları yalnız yönetici ve görüntüleyiciye. */
export const whatsNewFor = (manager: boolean): readonly WhatsNewRelease[] =>
  manager ? WHATS_NEW : WHATS_NEW.filter((r) => r.audience !== "managers");

/** İzleyenin en yeni notu; açılış penceresini bu kimlik belirler. */
export const latestWhatsNewFor = (manager: boolean): string | null => whatsNewFor(manager)[0]?.id ?? null;
