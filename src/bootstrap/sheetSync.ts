/**
 * Form tablosu eşitlemesi (2026-11-11): Google E-Tablolar'daki Meta form dökümü ("UNIXPADEL Form Kampanyası Verisi")
 * CSV dışa aktarımından okunur ve CRM'e düşer. Sunucu birkaç dakikada bir çeker; elle de tetiklenir.
 * 2026-12-01: birden çok sekme (Plate Padel, Padel Court, Ekim - 26, Kasım -26) aynı koşuda okunur.
 *
 *  - Yeni satır → lead (`source: import`, platform kimliği `sheet:<anahtar>`), ülke kuralıyla atanır, sorumluya
 *    bildirim gider (gerçek `CreateLead`). Form cevapları kodlara çevrilir (lead-intake `normalizeFormAnswers`).
 *  - Tekrar lead asla açılmaz: e-posta ya da telefon CRM'de herhangi bir lead'de (lead'in kendi alanı, kişi kaydı ya
 *    da birleştirilmiş kişi) varsa satır eklenmez ve CRM'deki lead'e hiç dokunulmaz (2026-12-01 kullanıcı kararı:
 *    "CRM'de olan kalsın, tablodan eklenmesin"). Yalnız silinmiş lead varsa da satır atlanır (yeniden açılmaz).
 *    Aynı kişi iki sekmede ya da iki satırda geçse de tek lead olur (ilk satır açar).
 *  - Not ya da "İletişime Geçildi mi?" sütununda "mail" geçiyorsa ve tablodan açılan lead'in yapılmış e-posta teması
 *    yoksa tahmini tarihli bir e-posta teması eklenir. Lead başına en çok bir tane: tekrar mail teması yazılmaz.
 *  - Oluşturma tarihi `quietBefore`'dan eski satır (geçmiş kayıt) bildirimsiz açılır: "yeni lead" zili/e-postası
 *    gitmez, reklam platformuna olay gitmez.
 *  - İdempotent: satır anahtarı e-posta + telefon + oluşturma zamanından (sekmeden bağımsız); temas eski kimlikle.
 *  - Önizleme (`dryRun`): hiçbir şey yazmadan aynı kararları sayar.
 * Kişisel veri loglanmaz ve rapora yazılmaz: yalnız sekme adı, satır numarası, sayılar ve kodlar.
 */
import { createHash } from "node:crypto";
import type { Db } from "../modules/shared/db";
import { createScheduler, DAY, MINUTE, type Logger, type Scheduler, type SheetSource } from "../modules/shared/kernel";
import { Email, PhoneNumber } from "../modules/shared/normalization";
import { countryCodeFrom, fold, normalizeFormAnswers } from "../modules/lead-intake/application";
import { localDayStart, type SalesPipeline } from "../modules/sales-pipeline/application";
import {
  DEFAULT_SUBJECTS,
  DEFAULT_TIME_ZONE,
  NO_CONTACT_FIELDS,
  isTerminal,
  type Lead,
  type Repositories,
  type StageCode,
  type UnitOfWork,
} from "../modules/sales-pipeline/domain";
import { PgUnitOfWork } from "../modules/sales-pipeline/infrastructure";
import { uuidGenerator } from "../modules/shared/kernel";

export const SHEET_ACTOR = { userId: "import", isAdmin: true } as const;

/** RFC 4180 CSV (tırnak, kaçış, CRLF). */
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

export interface SheetRow {
  /** Sekme adı (raporda satırın yeri); tek sekmede boş olabilir. */
  tab: string;
  /** Tablodaki satır numarası (başlık 1). */
  rowNo: number;
  key: string;
  createdRaw: string;
  createdAt: Date | null;
  campaign: string;
  platform: string;
  /** Soru sütunları (başlık → cevap); `normalizeFormAnswers` soruları başlıktan tanır. */
  answers: Record<string, string>;
  email: string;
  fullName: string;
  phone: string;
  country: string;
  note: string;
  /** "İletişime Geçildi mi?" sütunu (Plate Padel, Padel Court): "mail atildi" burada da olabilir. */
  contacted: string;
}

type HeaderKey = "created" | "campaign" | "platform" | "email" | "name" | "phone" | "country" | "note" | "contacted";

/** Başlık (katlanmış) → alan; ilk eşleşen sütun kullanılır. */
const HEADERS: Record<HeaderKey, string[]> = {
  created: ["created time", "created_time", "lead tarihi", "tarih"],
  campaign: ["campaign name", "kampanya"],
  platform: ["platform"],
  email: ["email", "e mail", "e posta"],
  name: ["full name", "ad soyad", "name"],
  phone: ["phone number", "telefon", "phone"],
  // Padel Court sekmesinde ülke sütunu yok; teslim yeri ("UK, Essex") ülkeye çevrilir.
  country: ["country", "ulke", "delivery location country and city", "delivery location"],
  note: ["note", "not", "notlar"],
  contacted: ["iletisime gecildi mi", "iletisime gecildi"],
};

/**
 * "11.7.26" (Meta dökümü, ay.gün.yıl), "2026-11-07…" (ISO) ya da "7.11.2026" (gün.ay.yıl; ilk parça 12'den büyükse).
 * Saat yoksa yerel 12:00. Tanınmazsa null.
 */
export function parseCreated(raw: string, timeZone: string = DEFAULT_TIME_ZONE): Date | null {
  const t = raw.trim();
  if (!t) return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(t)) {
    const d = new Date(t.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const m = /^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})$/.exec(t);
  if (!m) return null;
  let [a, b] = [Number(m[1]), Number(m[2])];
  const year = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  if (a > 12) [a, b] = [b, a]; // gün.ay
  const [month, day] = [a, b];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const ymd = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const start = localDayStart(ymd, 0, timeZone);
  return start ? new Date(start.getTime() + 12 * 3600_000) : null;
}

/** Tablo sayıya çevirdiği için "+" düşmüş numara: yalnız rakamsa (10–15 hane) başına "+" eklenir. */
export function sheetPhone(raw: string): string {
  const t = raw.trim().replace(/^p:/i, "");
  return /^\d{10,15}$/.test(t) ? `+${t}` : t;
}

export function sheetKey(email: string, phone: string, createdRaw: string): string {
  const base = `${email.trim().toLowerCase()}|${phone.replace(/\D/g, "")}|${createdRaw.trim()}`;
  return `sheet:${createHash("sha1").update(base).digest("hex").slice(0, 20)}`;
}

/** CSV → satırlar. Zorunlu başlıklar (e-posta, ad, telefon, oluşturma zamanı) yoksa `missing` dolar. */
export function readSheet(text: string, timeZone?: string, tab = ""): { rows: SheetRow[]; missing: string[] } {
  const table = parseCsv(text);
  const head = (table[0] ?? []).map((h) => fold(h));
  const at = (k: HeaderKey) => {
    for (const alias of HEADERS[k]) {
      const i = head.indexOf(alias);
      if (i >= 0) return i;
    }
    return -1;
  };
  const idx = Object.fromEntries((Object.keys(HEADERS) as HeaderKey[]).map((k) => [k, at(k)])) as Record<
    HeaderKey,
    number
  >;
  const missing = (["email", "name", "phone", "created"] as const).filter((k) => idx[k] < 0);
  if (missing.length) return { rows: [], missing: [...missing] };
  // Alan sütunları (ülke, "İletişime Geçildi mi?" gibi "?" ile bitenler dahil) soru sayılmaz.
  const fieldCols = new Set(Object.values(idx).filter((i) => i >= 0));
  const questionCols = (table[0] ?? [])
    .map((h, i) => ({ h, i }))
    .filter(({ h, i }) => !fieldCols.has(i) && (/\?\s*$/.test(h) || fold(h).split(" ").length >= 3));
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
  const rows = table.slice(1).map((r, n): SheetRow => {
    const email = cell(r, idx.email);
    const phone = sheetPhone(cell(r, idx.phone));
    const createdRaw = cell(r, idx.created);
    return {
      tab,
      rowNo: n + 2,
      key: sheetKey(email, phone, createdRaw),
      createdRaw,
      createdAt: parseCreated(createdRaw, timeZone),
      campaign: cell(r, idx.campaign),
      platform: cell(r, idx.platform),
      answers: Object.fromEntries(questionCols.map(({ h, i }) => [h, cell(r, i)])),
      email,
      fullName: cell(r, idx.name),
      phone,
      country: cell(r, idx.country),
      note: cell(r, idx.note),
      contacted: cell(r, idx.contacted),
    };
  });
  return { rows, missing: [] };
}

/** Satır sayıları (sekme başına ve toplam). */
export interface SheetSyncCounts {
  rows: number;
  created: number;
  /** Bunların kaçı bildirimsiz açıldı (geçmiş kayıt). */
  silent: number;
  /** CRM'de zaten olan kişinin açık lead'i bulundu (Excel aktarımı, Meta, site formu…); satır eklenmedi, lead'e dokunulmadı. */
  matched: number;
  /** Kişinin yalnız kapanmış (Kazanıldı/Kaybedildi) lead'i var: satır eklenmedi, lead'e dokunulmadı. */
  matchedClosed: number;
  /** Bu tablodan daha önce açılmış lead (yeniden çalıştırma). */
  rerun: number;
  mailContacts: number;
}

export interface SheetSyncReport extends SheetSyncCounts {
  /** E-posta temasının daha önce bu tablodan açılmış lead'e (sonraki koşuda) eklendiği satırlar. */
  mailOnExisting: number;
  skipped: { tab: string; rowNo: number; reason: string }[];
  failed: { tab: string; rowNo: number; code: string }[];
  /** Toplam yazma; değişiklik yoksa 0 (önizlemede yazılacak olan). */
  changes: number;
  /** Sekme başına sayılar (sekme adı → sayılar). */
  tabs: Record<string, SheetSyncCounts & { skipped: number; failed: number }>;
}

const SURFACE: Record<string, string> = { ig: "ig", instagram: "ig", fb: "fb", facebook: "fb" };

const emptyCounts = (): SheetSyncCounts => ({
  rows: 0,
  created: 0,
  silent: 0,
  matched: 0,
  matchedClosed: 0,
  rerun: 0,
  mailContacts: 0,
});

interface ExistingLead {
  id: string;
  deleted: boolean;
  stage: StageCode;
}

/**
 * Bu e-posta ya da telefonun geçtiği bütün lead'ler, silinmişler dahil, en yeni önce: lead'in kendi alanı, kişi kaydı
 * ve birleştirilmiş kişinin hedefi. Test lead'leri de sayılır (tekrar lead hiçbir durumda açılmaz).
 */
async function findExistingLeads(db: Db, email: string | null, phone: string | null): Promise<ExistingLead[]> {
  if (!email && !phone) return [];
  const rows = await db.query<{ id: string; deleted: boolean; current_stage: StageCode }>(
    `SELECT l.id, l.deleted_at IS NOT NULL AS deleted, l.current_stage
       FROM leads l
      WHERE ($1::text IS NOT NULL AND lower(l.email) = $1)
         OR ($2::text IS NOT NULL AND l.phone_e164 = $2)
         OR l.person_id IN (
              SELECT p.id FROM persons p
               WHERE ($1::text IS NOT NULL AND p.email_normalized = $1) OR ($2::text IS NOT NULL AND p.phone_e164 = $2)
              UNION
              SELECT p.merged_into_id FROM persons p
               WHERE p.merged_into_id IS NOT NULL
                 AND (($1::text IS NOT NULL AND p.email_normalized = $1) OR ($2::text IS NOT NULL AND p.phone_e164 = $2)))
      ORDER BY l.created_at DESC, l.id`,
    [email, phone],
  );
  return rows.map((r) => ({ id: r.id, deleted: r.deleted === true, stage: r.current_stage }));
}

/** Tablo satırlarını CRM'e işler. `pipeline` sunucunun asıl hattıdır (bildirim ve bölge ataması çalışsın). */
export async function syncSheet(
  deps: {
    pipeline: SalesPipeline;
    uow: UnitOfWork;
    db: Db;
    now: Date;
    timeZone?: string | undefined;
    /** Oluşturma tarihi bundan eski satır bildirimsiz açılır; verilmezse hepsi bildirimli. */
    quietBefore?: Date | undefined;
    /** true: hiçbir şey yazılmaz, kararlar sayılır (önizleme). */
    dryRun?: boolean | undefined;
  },
  rows: readonly SheetRow[],
): Promise<SheetSyncReport> {
  const { pipeline: sp, uow, db, now, quietBefore, dryRun = false } = deps;
  const report: SheetSyncReport = {
    ...emptyCounts(),
    mailOnExisting: 0,
    skipped: [],
    failed: [],
    changes: 0,
    tabs: {},
  };
  const tabOf = (r: SheetRow) => (report.tabs[r.tab] ??= { ...emptyCounts(), skipped: 0, failed: 0 });
  const bump = (r: SheetRow, k: keyof SheetSyncCounts) => {
    report[k]++;
    tabOf(r)[k]++;
  };
  // Önizleme: bu koşuda "açılacak" kişiler; aynı kişinin ikinci satırı eşleşme sayılır (yazma olmadığı için).
  const plannedNew = new Set<string>();

  for (const r of rows) {
    bump(r, "rows");
    const e = r.email ? Email.parse(r.email) : null;
    const email = e && e.ok ? e.value.value.toLowerCase() : null;
    // Ülke sütunu (ISO kodu, ad ya da teslim yeri). Telefon, lead açılırken nasıl okunacaksa eşleşmede de öyle okunur:
    // ülke kodsuz yazılmış numara ("698 …") ülke ipucuyla tanınır; yoksa aynı numara ikinci bir lead'e düşerdi.
    const country = countryCodeFrom(r.country);
    const p = r.phone ? PhoneNumber.parse(r.phone, country ?? undefined) : null;
    const phone = p && p.ok ? p.value.e164 : null;
    if (!email && !phone) {
      report.skipped.push({ tab: r.tab, rowNo: r.rowNo, reason: "kimliksiz" });
      tabOf(r).skipped++;
      continue;
    }
    const answers = normalizeFormAnswers({}, r.answers);
    const surface = SURFACE[fold(r.platform)] ?? null;

    let lead: Lead | undefined = await uow.run((repos) => repos.leads.findByPlatformId("import", r.key));
    // Yöneticinin sildiği lead (migration 0024): satır atlanır; ne güncellenir ne de yeniden açılır.
    if (lead?.deletion) {
      report.skipped.push({ tab: r.tab, rowNo: r.rowNo, reason: "silinmiş" });
      tabOf(r).skipped++;
      continue;
    }
    let createdNow = false;
    if (lead) bump(r, "rerun");
    else {
      const existing = await findExistingLeads(db, email, phone);
      const live = existing.filter((x) => !x.deleted);
      if (live.length) {
        // CRM'de zaten olan kişi: CRM'deki lead olduğu gibi kalır (alan, kampanya, temas, anahtar yazılmaz);
        // tablodaki satır eklenmez.
        bump(r, live.some((x) => !isTerminal(x.stage)) ? "matched" : "matchedClosed");
        continue;
      }
      if (existing.length) {
        // Kişinin bütün lead'leri silinmiş: yönetici kararı, yeniden açılmaz.
        report.skipped.push({ tab: r.tab, rowNo: r.rowNo, reason: "silinmiş" });
        tabOf(r).skipped++;
        continue;
      }
      if (dryRun && [email, phone].some((x) => x && plannedNew.has(x))) {
        bump(r, "matched");
        continue;
      }
    }

    if (!lead) {
      const silent = Boolean(quietBefore && r.createdAt && r.createdAt.getTime() < quietBefore.getTime());
      if (dryRun) {
        for (const x of [email, phone]) if (x) plannedNew.add(x);
        bump(r, "created");
        if (silent) bump(r, "silent");
        report.changes++;
        if (fold(`${r.note} ${r.contacted}`).includes("mail")) bump(r, "mailContacts");
        continue;
      }
      // Ülke sütunu; yoksa ya da "90" gibi bir arama koduysa telefonun ülkesi.
      let resolved = country;
      if (!resolved && phone) {
        const pp = PhoneNumber.parse(phone);
        if (pp.ok && pp.value.country) resolved = pp.value.country;
      }
      const extra: Record<string, unknown> = { sheet_key: r.key, sheet_row: r.rowNo };
      if (r.tab) extra["sheet_tab"] = r.tab;
      if (!country && resolved) extra["country_source"] = "phone";
      if (r.country && !countryCodeFrom(r.country)) extra["country_raw"] = r.country;
      if (answers.unmatched.length) extra["unmatched_answers"] = answers.unmatched;
      const created = await sp.createLead.execute({
        source: "import",
        platformLeadId: r.key,
        fullName: r.fullName || r.email || "Form",
        email: email,
        // Eşleşmede okunan numara (E.164); okunamadıysa ham değer (CreateLead `phone_raw`'a düşürür).
        phone: phone ?? (r.phone || null),
        country: resolved,
        campaign: { campaignName: r.campaign || null },
        installSite: answers.installSite,
        installTimeline: answers.installTimeline,
        customerProfile: answers.customerProfile,
        courtCountBand: answers.courtCountBand,
        ...(answers.courtCount !== null ? { courtCount: answers.courtCount } : {}),
        adSurface: surface,
        extraAnswers: extra,
        createdAt: r.createdAt,
        actor: null,
        parseMode: "lenient",
        invalidPhone: "drop",
        silent,
      });
      if (!created.ok) {
        report.failed.push({ tab: r.tab, rowNo: r.rowNo, code: created.error.code });
        tabOf(r).failed++;
        continue;
      }
      lead = created.value.lead;
      if (created.value.created) {
        bump(r, "created");
        if (silent) bump(r, "silent");
        report.changes++;
        createdNow = true;
      }
    }

    // "mail atildi" → e-posta teması; yalnız bu tablodan açılan lead'e, hiç yapılmış e-posta teması yoksa (en çok bir).
    if (fold(`${r.note} ${r.contacted}`).includes("mail")) {
      const l = lead;
      const legacyId = `${r.key}:mail_sent`;
      const check = async (repos: Repositories) => {
        if (await repos.activities.findByLegacyId(legacyId)) return false;
        const acts = await repos.activities.listByLead(l.id);
        return !acts.some((a) => a.doneAt !== null && a.type === "email");
      };
      const added = dryRun
        ? await uow.run(check)
        : await uow.run(async (repos) => {
            if (!(await check(repos))) return false;
            const at = r.createdAt ? new Date(r.createdAt.getTime() - 3 * 3600_000) : now;
            await repos.activities.insert({
              id: uuidGenerator.next(),
              leadId: l.id,
              type: "email",
              subject: DEFAULT_SUBJECTS.email,
              dueAt: at,
              doneAt: at,
              notes: "",
              autoCreated: false,
              createdByChangeId: null,
              createdByUserId: SHEET_ACTOR.userId,
              legacyId,
              ...NO_CONTACT_FIELDS,
              outcome: "awaiting_reply",
              doneByUserId: l.assignedUserId,
              dateEstimated: true,
              createdAt: now,
              updatedAt: now,
            });
            return true;
          });
      if (added) {
        bump(r, "mailContacts");
        if (!createdNow) report.mailOnExisting++;
        report.changes++;
        // İlk temas Yeni lead'i İletişim kuruldu'ya taşır (ADR-0017); kaynağı `import` olduğu için reklama gitmez.
        const cur = dryRun ? undefined : await uow.run((repos) => repos.leads.findById(l.id));
        if (cur?.currentStage === "NEW") {
          const moved = await sp.changeLeadStage.execute({ leadId: l.id, target: "CONTACTED", actor: SHEET_ACTOR });
          if (!moved.ok) report.failed.push({ tab: r.tab, rowNo: r.rowNo, code: moved.error.code });
        }
      }
    }
  }
  return report;
}

type ReportSummary = Omit<SheetSyncReport, "skipped" | "failed"> & { skipped: number; failed: number };

export interface SheetSyncStatus {
  enabled: boolean;
  minutes: number;
  /** Okunan sekmelerin adları (adres asla). */
  sources: string[];
  running: boolean;
  lastRunAt: string | null;
  lastOkAt: string | null;
  /** Okunamayan sekmeler "Ad: neden" olarak; hepsi okunduysa null. */
  lastError: string | null;
  lastReport: ReportSummary | null;
}

export interface SheetSync {
  status(): SheetSyncStatus;
  /** Elle tetikle; çalışıyorsa bitmesini bekler. */
  runNow(): Promise<SheetSyncStatus>;
  /** Yazmadan: bütün sekmeler okunur, kararlar sayılır. */
  preview(): Promise<{ report: ReportSummary; errors: string[] }>;
  scheduler: Scheduler;
}

const summarize = (r: SheetSyncReport): ReportSummary => ({
  ...r,
  skipped: r.skipped.length,
  failed: r.failed.length,
});

/**
 * Sunucu içinde zamanlanmış eşitleme. `fetchText` bir sekmenin CSV'sini getirir (testlerde sahte). Bir sekmenin
 * hatası ötekileri durdurmaz; hata zamanlayıcıyı durdurmaz; durum yönetici göstergesine gider (adres asla).
 */
export function startSheetSync(opts: {
  pipeline: SalesPipeline;
  db: Db;
  minutes: number;
  /** Sekmeler; her biri sırayla okunur, satırları tek koşuda işlenir (sekmeler arası tekrar tek lead olur). */
  sources: readonly SheetSource[];
  fetchText: (source: SheetSource) => Promise<string>;
  logger: Logger;
  timeZone?: string | undefined;
  /** Oluşturma tarihi bu kadar günden eski satır bildirimsiz açılır (0: hepsi bildirimli). */
  quietDays?: number | undefined;
  start?: boolean | undefined;
}): SheetSync {
  const uow = new PgUnitOfWork(opts.db, uuidGenerator);
  const st: SheetSyncStatus = {
    enabled: true,
    minutes: opts.minutes,
    sources: opts.sources.map((s) => s.label),
    running: false,
    lastRunAt: null,
    lastOkAt: null,
    lastError: null,
    lastReport: null,
  };
  const readAll = async (): Promise<{ rows: SheetRow[]; errors: string[] }> => {
    const rows: SheetRow[] = [];
    const errors: string[] = [];
    for (const source of opts.sources) {
      try {
        const text = await opts.fetchText(source);
        const r = readSheet(text, opts.timeZone, source.label);
        if (r.missing.length) throw new Error(`Tabloda zorunlu sütun yok: ${r.missing.join(", ")}`);
        rows.push(...r.rows);
      } catch (e) {
        errors.push(`${source.label}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return { rows, errors };
  };
  const deps = (dryRun: boolean) => {
    const now = new Date();
    return {
      pipeline: opts.pipeline,
      uow,
      db: opts.db,
      now,
      timeZone: opts.timeZone,
      quietBefore: opts.quietDays ? new Date(now.getTime() - opts.quietDays * DAY) : undefined,
      dryRun,
    };
  };
  const run = async () => {
    st.running = true;
    st.lastRunAt = new Date().toISOString();
    try {
      const { rows, errors } = await readAll();
      const r = await syncSheet(deps(false), rows);
      st.lastReport = summarize(r);
      st.lastError = errors.length ? errors.join(" · ") : null;
      if (errors.length < opts.sources.length) st.lastOkAt = new Date().toISOString();
      if (errors.length) opts.logger.warn("form tablosu sekmesi okunamadı", { errors });
      if (r.changes) {
        opts.logger.info("form tablosu eşitlendi", {
          rows: r.rows,
          created: r.created,
          silent: r.silent,
          matched: r.matched,
          matchedClosed: r.matchedClosed,
          mailContacts: r.mailContacts,
          failed: r.failed.map((f) => `${f.tab}#${f.rowNo}:${f.code}`),
        });
      }
    } catch (e) {
      st.lastError = e instanceof Error ? e.message : String(e);
      opts.logger.warn("form tablosu eşitlenemedi", { error: st.lastError });
    } finally {
      st.running = false;
    }
  };
  const scheduler = createScheduler(
    [{ name: "sheet-sync", everyMs: opts.minutes * MINUTE, runAtStart: true, run }],
    opts.logger,
  );
  if (opts.start ?? true) scheduler.start();
  return {
    status: () => ({ ...st }),
    async runNow() {
      await scheduler.runNow("sheet-sync");
      return { ...st };
    },
    async preview() {
      const { rows, errors } = await readAll();
      return { report: summarize(await syncSheet(deps(true), rows)), errors };
    },
    scheduler,
  };
}

/** CSV adresinden metin; tablo herkese açık değilse Google giriş sayfası (HTML) döner. */
export async function fetchSheetCsv(url: string): Promise<string> {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`Tablo okunamadı (HTTP ${res.status}).`);
  const text = await res.text();
  if (/^\s*</.test(text)) throw new Error("Tablo CSV vermedi: bağlantı paylaşımı kapalı ya da adres yanlış.");
  return text;
}

/**
 * Sunucu bağlantısı: `SHEET_SYNC_CSV_URL` tanımlıysa eşitleme sunucunun asıl hattıyla başlar (bölge ataması ve
 * "yeni lead" bildirimi çalışır); tanımlı değilse null.
 */
export function bootSheetSync(app: {
  pipeline: SalesPipeline;
  db: Db;
  config: { sheetSync: { sources: SheetSource[]; minutes: number; quietDays: number } };
  logger: Logger;
}): SheetSync | null {
  const { sources, minutes, quietDays } = app.config.sheetSync;
  if (!sources.length) return null;
  return startSheetSync({
    pipeline: app.pipeline,
    db: app.db,
    minutes,
    sources,
    quietDays,
    fetchText: (s) => fetchSheetCsv(s.url),
    logger: app.logger.child({ module: "sheet-sync" }),
  });
}
