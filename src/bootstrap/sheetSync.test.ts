/**
 * Form tablosu eşitlemesi (PGlite, sentetik CSV; kişisel veri yok): ayrıştırma, yeni lead, CRM'de olan kişiyle
 * eşleşme, "mail atildi" teması, idempotentlik, zamanlayıcı durumu.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgliteDb, migrate, MIGRATIONS_DIR, readMigrations, type Db } from "../modules/shared/db";
import { FixedClock, silentLogger, unwrap, uuidGenerator } from "../modules/shared/kernel";
import { createSalesPipeline, type SalesPipeline } from "../modules/sales-pipeline/application";
import { PgUnitOfWork } from "../modules/sales-pipeline/infrastructure";
import { parseSheetSources } from "../modules/shared/kernel";
import { parseCreated, parseCsv, readSheet, sheetPhone, startSheetSync, syncSheet, type SheetRow } from "./sheetSync";

const NOW = new Date("2026-11-11T09:00:00Z");
const HEAD =
  "Campaign name,created_time,platform,where_will_the_court_be_installed?,when_do_you_plan_to_install?," +
  "which_best_describes_you?,how_many_courts_are_you_planning?,email,full_name,phone_number,country,note";
const CSV = [
  HEAD,
  "Kampanya A,11.7.26,ig,full_cover_padel_court_,within_3_months,investor_opening_a_new_padel_venue,2-3_courts,a1@example.test,Test Bir,905550000001,TR,mail atildi",
  "Kampanya A,11.8.26,fb,coastal_/_windy_site,in_3-6_months,padel_club_owner_/_operator,1_court,a2@example.test,Test Iki,447700000002,,",
  'Kampanya A,11.9.26,ig,"çatı_/_teras",şimdilik_araştırıyorum,evim_için_özel_kort,7+_kort,mevcut@example.test,Test Uc,######,90,mail atildi',
  "Kampanya A,11.10.26,ig,rooftop,within_3_months,distributor_/_reseller,1_court,,,,,",
].join("\r\n");

let db: Db;
let sp: SalesPipeline;
let uow: PgUnitOfWork;

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db, readMigrations(MIGRATIONS_DIR));
  uow = new PgUnitOfWork(db, uuidGenerator);
  sp = createSalesPipeline({
    uow,
    clock: new FixedClock(NOW),
    ids: uuidGenerator,
    platforms: { enabledProviders: () => [] },
    events: { publish: async () => {} },
    logger: silentLogger,
    undoWindowMs: 0,
  });
  // CRM'de zaten olan kişi (ör. Excel aktarımı): açık lead'i, e-posta teması yok.
  unwrap(
    await sp.createLead.execute({
      source: "import",
      fullName: "Mevcut",
      email: "mevcut@example.test",
      country: "TR",
      extraAnswers: { excel_no: "7" },
      actor: { userId: "import", isAdmin: true },
      assignedUserId: "32",
    }),
  );
});
afterAll(() => db.close());

describe("ayrıştırma", () => {
  it("CSV tırnak ve CRLF; tarih ay.gün.yıl; telefona + eklenir", () => {
    expect(parseCsv('a,"b,c"\r\n"x""y",z\r\n')).toEqual([
      ["a", "b,c"],
      ['x"y', "z"],
    ]);
    expect(parseCreated("11.7.26")?.toISOString()).toBe("2026-11-07T09:00:00.000Z");
    expect(parseCreated("25.11.2026")?.toISOString()).toBe("2026-11-25T09:00:00.000Z");
    expect(parseCreated("x")).toBeNull();
    expect(sheetPhone("905550000001")).toBe("+905550000001");
    expect(sheetPhone("######")).toBe("######");
    const { rows, missing } = readSheet(CSV);
    expect(missing).toEqual([]);
    expect(rows).toHaveLength(4);
    expect(Object.keys(rows[0]!.answers)).toHaveLength(4);
  });

  it("zorunlu sütun yoksa missing", () => {
    expect(readSheet("a,b\n1,2").missing).toEqual(["email", "name", "phone", "created"]);
  });
});

describe("syncSheet", () => {
  it("yeni lead, mevcut kişiye dokunulmaz, mail teması; ikinci koşu değişiklik yok", async () => {
    const { rows } = readSheet(CSV);
    const r = await syncSheet({ pipeline: sp, uow, db, now: NOW }, rows);
    expect(r).toMatchObject({ rows: 4, created: 2, matched: 1, mailContacts: 1, mailOnExisting: 0 });
    expect(r.skipped).toEqual([{ tab: "", rowNo: 5, reason: "kimliksiz" }]);

    const leads = await db.query<{
      email: string;
      country: string | null;
      install_site: string | null;
      install_timeline: string | null;
      customer_profile: string | null;
      court_count_band: string | null;
      ad_surface: string | null;
      phone_e164: string | null;
      extra_answers: Record<string, unknown>;
      campaign_name: string | null;
    }>(
      "SELECT email, country, install_site, install_timeline, customer_profile, court_count_band, ad_surface, phone_e164, extra_answers, campaign_name FROM leads ORDER BY email",
    );
    const a1 = leads.find((l) => l.email === "a1@example.test")!;
    expect(a1).toMatchObject({
      country: "TR",
      install_site: "covered_court",
      install_timeline: "m0_3",
      customer_profile: "investor",
      court_count_band: "2_3",
      ad_surface: "ig",
      phone_e164: "+905550000001",
      campaign_name: "Kampanya A",
    });
    const a2 = leads.find((l) => l.email === "a2@example.test")!;
    // Ülke sütunu boş → telefondan (GB), köken işaretli.
    expect(a2).toMatchObject({
      country: "GB",
      install_site: "beach_windy",
      install_timeline: "m3_6",
      customer_profile: "club_operator",
    });
    expect(a2.extra_answers["country_source"]).toBe("phone");
    // Mevcut lead (CRM'de olan kalır): yeni lead açılmadı; alan, kampanya, anahtar ve e-posta teması yazılmadı.
    const ex = leads.find((l) => l.email === "mevcut@example.test")!;
    expect(ex).toMatchObject({
      install_site: null,
      install_timeline: null,
      customer_profile: null,
      court_count_band: null,
      campaign_name: null,
    });
    expect(ex.extra_answers["sheet_key"]).toBeUndefined();
    const exActs = await db.query<{ n: number | string }>(
      "SELECT count(*) AS n FROM activities a JOIN leads l ON l.id = a.lead_id WHERE l.email = 'mevcut@example.test'",
    );
    expect(Number(exActs[0]!.n)).toBe(0);
    expect(leads).toHaveLength(3);

    const again = await syncSheet({ pipeline: sp, uow, db, now: NOW }, rows);
    expect(again).toMatchObject({ created: 0, rerun: 2, matched: 1, mailContacts: 0, changes: 0 });
    // "mail atildi" ilk temastır (ADR-0017): yalnız o lead İletişim kuruldu'ya geçer, mevcut lead'e dokunulmaz.
    const stages = await db.query<{ email: string; s: string }>("SELECT email, current_stage AS s FROM leads");
    expect(Object.fromEntries(stages.map((x) => [x.email, x.s]))).toMatchObject({
      "a1@example.test": "CONTACTED",
      "a2@example.test": "NEW",
      "mevcut@example.test": "NEW",
    });
  });

  it("zamanlanmış eşitleme durumu ve hata", async () => {
    const ok = startSheetSync({
      pipeline: sp,
      db,
      minutes: 5,
      sources: [{ label: "Kasım -26", url: "x" }],
      fetchText: async () => CSV,
      logger: silentLogger,
      start: false,
    });
    const s = await ok.runNow();
    expect(s).toMatchObject({
      enabled: true,
      sources: ["Kasım -26"],
      lastError: null,
      lastReport: { rows: 4, changes: 0, tabs: { "Kasım -26": { rows: 4 } } },
    });
    // Bir sekme okunamazsa öteki yine işlenir; hata sekme adıyla yazılır (adres asla).
    const half = startSheetSync({
      pipeline: sp,
      db,
      minutes: 5,
      sources: [
        { label: "Bozuk", url: "b" },
        { label: "Kasım -26", url: "k" },
      ],
      fetchText: async (src) => (src.url === "b" ? "foo,bar\n1,2" : CSV),
      logger: silentLogger,
      start: false,
    });
    const h = await half.runNow();
    expect(h.lastError).toContain("Bozuk: Tabloda zorunlu sütun");
    expect(h.lastOkAt).not.toBeNull();
    expect(h.lastReport).toMatchObject({ rows: 4, changes: 0 });
  });
});

describe("parseSheetSources", () => {
  it("virgülle ayrılmış adresler, isteğe bağlı ad; ad yoksa gid", () => {
    expect(
      parseSheetSources(
        "Plate Padel=https://x/export?format=csv&gid=618, https://x/export?format=csv&gid=112 ,https://x/export?format=csv&gid=618",
      ),
    ).toEqual([
      { label: "Plate Padel", url: "https://x/export?format=csv&gid=618" },
      { label: "sekme 112", url: "https://x/export?format=csv&gid=112" },
    ]);
    expect(parseSheetSources("  ")).toEqual([]);
  });
});

/**
 * Birden çok sekme ve tekrar koruması (2026-12-01). Plate Padel / Padel Court sekme biçimi: "E-mail", ülke ya da teslim
 * yeri, "İletişime Geçildi mi?" ve ayrı NOTE sütunu.
 */
describe("sekmeler ve tekrar koruması", () => {
  const PLATE_HEAD =
    "Campaign name,Platform,Created time,Full name,Phone number,Country,E-mail,where_do_you_plan_to_install_the_court(s)?," +
    "what_is_your_estimated_project_timeline?,how_many_courts_do_you_need?,İletişime Geçildi mi?,NOTE";
  const COURT_HEAD =
    "Campaign name,Platform,Created time,Full name,Phone number,E-mail,where_do_you_plan_to_install_the_court(s)?," +
    "what_is_your_estimated_project_timeline?,how_many_courts_do_you_need?,delivery_location_(country_and_city),İletişime Geçildi mi?,NOTE";
  const NOW2 = new Date("2026-12-01T09:00:00Z");
  let db2: Db;
  let uow2: PgUnitOfWork;
  let sp2: SalesPipeline;
  const published: string[] = [];

  const plate = (rows: string[]) => readSheet([PLATE_HEAD, ...rows].join("\n"), undefined, "Plate Padel").rows;
  const court = (rows: string[]) => readSheet([COURT_HEAD, ...rows].join("\n"), undefined, "Padel Court").rows;
  const count = async (sql: string) => Number((await db2.query<{ n: number | string }>(sql))[0]!.n);
  const leadsOf = (email: string) =>
    db2.query<{ id: string; extra_answers: Record<string, unknown>; country: string | null }>(
      "SELECT id, extra_answers, country FROM leads WHERE email = $1",
      [email],
    );
  const emailActs = (leadId: string) =>
    count(
      `SELECT count(*) AS n FROM activities WHERE lead_id = '${leadId}' AND type = 'email' AND done_at IS NOT NULL`,
    );
  const sync = (rows: SheetRow[], extra: { dryRun?: boolean; quietBefore?: Date } = {}) =>
    syncSheet({ pipeline: sp2, uow: uow2, db: db2, now: NOW2, ...extra }, rows);
  const seed = (email: string, phone: string | null) =>
    sp2.createLead.execute({
      source: "import",
      fullName: "Var Olan",
      email,
      phone,
      country: "DE",
      actor: { userId: "import", isAdmin: true },
      assignedUserId: "32",
    });

  beforeAll(async () => {
    db2 = await createPgliteDb();
    await migrate(db2, readMigrations(MIGRATIONS_DIR));
    uow2 = new PgUnitOfWork(db2, uuidGenerator);
    sp2 = createSalesPipeline({
      uow: uow2,
      clock: new FixedClock(NOW2),
      ids: uuidGenerator,
      platforms: { enabledProviders: () => ["meta"] },
      events: { publish: async (evs) => void published.push(...evs.map((e) => `${e.type}:${e.leadId}`)) },
      logger: silentLogger,
      undoWindowMs: 0,
    });
  });
  afterAll(() => db2.close());

  it("İletişime Geçildi mi? → e-posta teması; teslim yeri → ülke; o sütun soru sayılmaz", async () => {
    const rows = [
      ...plate([
        "K,ig,7.24.26,Plaka Bir,905550000101,TR,p1@example.test,existing_asphalt_or_concrete,within_3-6_months,4,mail atildi,",
      ]),
      ...court([
        'K,fb,5.1.26,Kort Bir,447700000201,c1@example.test,full_cover_padel_court_,asap,1,"UK, Essex",Mail atildi,',
      ]),
    ];
    expect(Object.keys(rows[0]!.answers)).not.toContain("İletişime Geçildi mi?");
    const r = await sync(rows);
    expect(r).toMatchObject({ created: 2, mailContacts: 2, failed: [] });
    expect(r.tabs).toMatchObject({ "Plate Padel": { rows: 1, created: 1 }, "Padel Court": { rows: 1, created: 1 } });
    const [c1] = await leadsOf("c1@example.test");
    expect(c1!.country).toBe("GB");
    expect(c1!.extra_answers["country_source"]).toBeUndefined();
    expect(c1!.extra_answers["sheet_tab"]).toBe("Padel Court");
    expect(await emailActs(c1!.id)).toBe(1);
  });

  it("aynı kişi iki sekmede: tek lead, tek mail teması; ikinci koşuda yazma yok", async () => {
    const rows = [
      ...plate(["K,ig,8.2.26,İki Sekme,905550000102,TR,both@example.test,a,b,2,mail atildi,"]),
      ...court(["K,ig,6.3.26,Iki Sekme,905550000102,both@example.test,a,b,2,Türkiye,mail atildi,"]),
    ];
    const r = await sync(rows);
    expect(r).toMatchObject({ created: 1, matched: 1, mailContacts: 1 });
    const leads = await leadsOf("both@example.test");
    expect(leads).toHaveLength(1);
    expect(leads[0]!.extra_answers["sheet_keys"]).toBeUndefined();
    expect(await emailActs(leads[0]!.id)).toBe(1);
    const again = await sync(rows);
    expect(again).toMatchObject({ created: 0, mailContacts: 0, changes: 0 });
  });

  it("yalnız telefon eşleşir (e-posta farklı): yeni lead açılmaz, CRM'deki lead değişmez", async () => {
    const before = unwrap(await seed("eski-adres@example.test", "+905550000103")).lead;
    const r = await sync(plate(["K,ig,9.1.26,Tel Ayni,905550000103,TR,yeni-adres@example.test,a,b,1,mail atildi,"]));
    expect(r).toMatchObject({ created: 0, matched: 1, mailContacts: 0, changes: 0 });
    expect(await leadsOf("yeni-adres@example.test")).toHaveLength(0);
    const [after] = await leadsOf("eski-adres@example.test");
    expect(after!.extra_answers).toEqual(before.extraAnswers);
    expect(await emailActs(before.id)).toBe(0);
  });

  it("ülke kodsuz numara teslim yeri ülkesiyle okunur: aynı numara ikinci lead açmaz", async () => {
    const r = await sync([
      ...plate(["K,ig,9.7.26,Yunan Bir,306981234567,GR,gr1@example.test,a,b,1,,"]),
      ...court(["K,ig,5.30.26,Yunan Iki,698 123 4567,gr2@example.test,a,b,1,Athens Greece,,"]),
    ]);
    expect(r).toMatchObject({ created: 1, matched: 1 });
    expect(await leadsOf("gr2@example.test")).toHaveLength(0);
  });

  it("yalnız kapanmış lead: bağlanır, yeni lead ve mail teması yok; yalnız silinmiş lead: atlanır", async () => {
    const lost = unwrap(await seed("kayip@example.test", null)).lead;
    await db2.query("UPDATE leads SET current_stage = 'LOST' WHERE id = $1", [lost.id]);
    const gone = unwrap(await seed("silinen@example.test", null)).lead;
    await db2.query("UPDATE leads SET deleted_at = now(), deleted_by = 'admin', delete_reason = 'test' WHERE id = $1", [
      gone.id,
    ]);
    const r = await sync(
      plate([
        "K,ig,9.2.26,Kayip,,DE,kayip@example.test,a,b,1,mail atildi,",
        "K,ig,9.3.26,Silinen,,DE,silinen@example.test,a,b,1,mail atildi,",
      ]),
    );
    expect(r).toMatchObject({ created: 0, matchedClosed: 1, mailContacts: 0 });
    expect(r.skipped).toEqual([{ tab: "Plate Padel", rowNo: 3, reason: "silinmiş" }]);
    expect(await leadsOf("kayip@example.test")).toHaveLength(1);
    expect(await leadsOf("silinen@example.test")).toHaveLength(1);
    expect(await emailActs(lost.id)).toBe(0);
  });

  it("eski satır bildirimsiz ve outbox'sız açılır; yeni satır bildirimli", async () => {
    published.length = 0;
    const r = await sync(
      plate([
        "K,ig,9.4.26,Eski Satir,905550000104,TR,eski@example.test,a,b,1,,",
        "K,ig,11.30.26,Yeni Satir,905550000105,TR,yeni@example.test,a,b,1,,",
      ]),
      { quietBefore: new Date("2026-11-24T00:00:00Z") },
    );
    expect(r).toMatchObject({ created: 2, silent: 1 });
    const [old] = await leadsOf("eski@example.test");
    const [fresh] = await leadsOf("yeni@example.test");
    expect(published.some((p) => p.endsWith(old!.id))).toBe(false);
    expect(published).toContain(`LeadCreated:${fresh!.id}`);
    const outbox = (id: string) =>
      count(
        `SELECT count(*) AS n FROM outbound_conversion_events o JOIN lead_stage_events s ON s.id = o.stage_event_id WHERE s.lead_id = '${id}'`,
      );
    expect(await outbox(old!.id)).toBe(0);
    expect(await outbox(fresh!.id)).toBe(1);
  });

  it("önizleme hiçbir şey yazmaz ve gerçek koşuyla aynı sayıları verir", async () => {
    const rows = [
      ...plate(["K,ig,9.5.26,Onizleme,905550000106,TR,onizleme@example.test,a,b,1,mail atildi,"]),
      ...court(["K,ig,6.5.26,Onizleme,905550000106,onizleme@example.test,a,b,1,Türkiye,mail atildi,"]),
      ...plate(["K,ig,9.6.26,Tel Ayni,905550000103,TR,yeni-adres@example.test,a,b,1,,"]),
    ];
    const before = await count("SELECT count(*) AS n FROM leads");
    const acts = await count("SELECT count(*) AS n FROM activities");
    const dry = await sync(rows, { dryRun: true });
    expect(await count("SELECT count(*) AS n FROM leads")).toBe(before);
    expect(await count("SELECT count(*) AS n FROM activities")).toBe(acts);
    const real = await sync(rows);
    for (const k of ["created", "matched", "matchedClosed", "mailContacts"] as const) expect(dry[k]).toBe(real[k]);
    expect(real).toMatchObject({ created: 1, matched: 2, mailContacts: 1 });
  });
});
