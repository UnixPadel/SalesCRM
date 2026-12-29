import { describe, expect, it } from "vitest";
import type { LeadListDto } from "../../modules/sales-pipeline/api/dto";
import { LIVE_SOURCES, OLD_FORM_SOURCE } from "../boardFilter";
import { drillDownParams, type ReportFilters } from "../report/drillDown";
import { csvCell, toCsv } from "./csv";
import { phoneText } from "../contact/trackingView";
import { COLUMNS, columnById, columnRuns, type Ctx } from "./listColumns";
import {
  activeFilterCount,
  applyFilters,
  clientFilters,
  hasFilterParams,
  searchRows,
  serverParams,
  sortRows,
  valueCounts,
} from "./listFilter";

/** Sentetik liste öğeleri (kişisel veri yok). */
const lead = (i: number, over: Partial<LeadListDto> = {}): LeadListDto =>
  ({
    id: `l${i}`,
    fullName: `Lead ${i}`,
    email: null,
    phoneE164: null,
    company: "",
    country: "TR",
    assignedUserId: "u1",
    currentStage: "NEW",
    source: "import",
    createdAt: `2026-10-${String(10 + i).padStart(2, "0")}T06:00:00.000Z`,
    customerStatus: null,
    products: [],
    installSite: null,
    installTimeline: null,
    customerProfile: null,
    courtCountBand: null,
    adSurface: null,
    campaign: { campaignName: null },
    extraAnswers: { excel_no: String(i) },
    notes: "",
    warnings: [],
    nextActivity: null,
    proposal: { given: false, at: null, via: null },
    contact: { state: "never", count: 0, firstAt: null, lastAt: null, replied: false, channels: {}, lastOutcome: null },
    ...over,
  }) as unknown as LeadListDto;

const mailed = {
  count: 1,
  firstAt: "2026-10-20T06:00:00Z",
  lastAt: "2026-10-20T06:00:00Z",
  firstReplyAt: null,
  firstReplyEstimated: false,
};
const ROWS: LeadListDto[] = [
  lead(1, {
    contact: {
      state: "contacted",
      count: 1,
      firstAt: mailed.firstAt,
      lastAt: mailed.lastAt,
      replied: false,
      channels: { email: mailed },
    } as never,
  }),
  lead(2, { assignedUserId: null, extraAnswers: { excel_no: "2", excel_owner: "Enes" }, installTimeline: "m0_3" }),
  lead(3, {
    customerStatus: "buyer_ready",
    proposal: { given: true, at: "2026-10-25T06:00:00Z", via: "stage" },
    products: [
      { productId: 21, qty: 2 },
      { productId: 27, qty: 1 },
    ],
  }),
  lead(4, {
    contact: { state: "legacy", count: 0, firstAt: null, lastAt: null, replied: false, channels: {} } as never,
    country: "DE",
  }),
];

const ctx: Ctx = {
  t: (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k),
  lang: "tr",
  day: (iso) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(iso)),
  nameOf: (id) => id ?? "pool",
  stageName: (c) => c,
  countryName: (c) => c,
  sourceName: (s) => s,
  productName: (id) => ({ 21: "Standard Padel Court", 27: "Padel Court Cover" })[id] ?? `#${id}`,
  now: Date.parse("2026-11-10T09:00:00Z"),
};
const run = (qs: string) => {
  const p = new URLSearchParams(qs);
  return applyFilters(searchRows(ROWS, p.get("q")), clientFilters(p, "u1"), ctx).map((l) => l.id);
};

describe("listFilter", () => {
  it("değer süzgeçleri: mail evet/hayır/eski kayıt, durum none, sorumlu me/pool, ülke", () => {
    expect(run("f_mail=yes")).toEqual(["l1"]);
    expect(run("f_mail=legacy")).toEqual(["l4"]);
    expect(run("f_mail=no")).toEqual(["l2", "l3"]);
    expect(run("f_status=buyer_ready")).toEqual(["l3"]);
    expect(run("f_status=none")).toEqual(["l1", "l2", "l4"]);
    expect(run("owner=pool")).toEqual(["l2"]);
    expect(run("owner=me")).toEqual(["l1", "l3", "l4"]);
    expect(run("country=de")).toEqual(["l4"]);
    expect(run("f_excelOwner=Enes")).toEqual(["l2"]);
    expect(run("f_products=21&f_proposal=yes")).toEqual(["l3"]);
    expect(run("f_products=27")).toEqual(["l3"]);
    expect(run("f_products=none")).toEqual(["l1", "l2", "l4"]);
  });

  it("metin ve arama: Excel No eşleşir; tarih aralığı İstanbul günüyle uçlar dahil", () => {
    expect(run("q=3")).toEqual(["l3"]);
    expect(run("f_name=lead 2")).toEqual(["l2"]);
    expect(run("f_created=2026-10-12..2026-10-13")).toEqual(["l2", "l3"]);
  });

  it("saatli tarih aralığı (raporun son 24 saati) ana göre süzer, uçlar dahil", () => {
    expect(run("f_created=2026-10-12T06:00:00.000Z..2026-10-13T06:00:00.000Z")).toEqual(["l2", "l3"]);
    expect(run("f_created=2026-10-12T06:00:00.001Z..2026-10-13T05:59:59.999Z")).toEqual([]);
    expect(run("f_created=2026-10-13T00:00:00.000Z..")).toEqual(["l3", "l4"]);
  });

  it("sayılı değer listesi ve kendi süzgeci hariç sayım", () => {
    const counts = valueCounts(ROWS, columnById.get("mail")!, ctx);
    expect(counts.map((c) => [c.value, c.count])).toEqual([
      ["yes", 1],
      ["no", 2],
      ["legacy", 1],
    ]);
    const filters = clientFilters(new URLSearchParams("f_mail=yes&country=TR"), "u1");
    expect(applyFilters(ROWS, filters, ctx, "mail").map((l) => l.id)).toEqual(["l1", "l2", "l3"]);
  });

  it("süzgeç menüsünün etiketleri düz yazıdır; ✔/✘ yalnız dışa aktarmada kalır", () => {
    const mail = columnById.get("mail")!;
    expect(
      valueCounts(ROWS, mail, ctx)
        .map((c) => c.label)
        .join(""),
    ).not.toMatch(/[✔✘]/);
    expect(ROWS.map((l) => mail.csv(l, ctx)[0])).toContain("✔");
  });

  it("müşteri durumu menüdeki sırayla dizilir, durumu girilmemiş lead sona kalır", () => {
    const rows = [
      lead(1),
      lead(2, { customerStatus: "buyer_ready" }),
      lead(3, { customerStatus: "interested" }),
      lead(4, { customerStatus: "collecting_prices" }),
    ];
    expect(sortRows(rows, "status", ctx).map((l) => l.id)).toEqual(["l3", "l4", "l2", "l1"]);
  });

  it("eski form düğmeleri sunucuda süzer ve yüklenen kümeyle aynı sonucu verir", () => {
    const rows = [lead(1, { source: "campaign_sheet" }), lead(2), lead(3, { source: "meta_form" })];
    const open = (source: string) => {
      const p = new URLSearchParams({ owner: "me", source });
      expect(serverParams(p).get("source")).toBe(source);
      expect(serverParams(p).has("owner")).toBe(false);
      expect(activeFilterCount(p)).toBe(2);
      return applyFilters(rows, clientFilters(p, "u1"), ctx).map((l) => l.id);
    };
    expect(open(OLD_FORM_SOURCE)).toEqual(["l1"]);
    expect(open(LIVE_SOURCES)).toEqual(["l2", "l3"]);
  });

  it("kararlı sıralama, URL anahtarları ve süzgeç sayacı", () => {
    expect(sortRows(ROWS, null, ctx).map((l) => l.id)).toEqual(["l4", "l3", "l2", "l1"]);
    expect(sortRows(ROWS, "name", ctx).map((l) => l.id)).toEqual(["l1", "l2", "l3", "l4"]);
    const p = new URLSearchParams("sort=-name&size=200&contact=never&f_mail=no&q=x");
    expect(activeFilterCount(p)).toBe(3);
    expect(hasFilterParams(new URLSearchParams("sort=name"))).toBe(false);
    expect(hasFilterParams(new URLSearchParams("from=report"))).toBe(true);
    // Sınır istenmez: süzgeç, sıralama ve sayım bütün lead'lerle yapılır.
    expect(serverParams(p).toString()).toBe("contact=never");
    expect(serverParams(new URLSearchParams("owner=me&sort=createdAt")).toString()).toBe("");
    expect(new Set(COLUMNS.map((c) => c.param)).size).toBe(COLUMNS.length);
  });
});

describe("telefon sütunu", () => {
  it("numarayı okunur yazar; hızlı arama biçimli ya da bitişik yazımla bulur; tek sütun", () => {
    expect(phoneText("+905321234567")).toBe("+90 532 123 45 67");
    expect(phoneText("+14155552671")).toBe("+1 415 555 2671");
    expect(phoneText("+4915112345678")).toBe("+49 151 123 456 78");
    expect(phoneText("+971501234567")).toBe("+971 501 234 567");
    expect(phoneText("0532 123")).toBe("0532 123");
    expect(phoneText(null)).toBe("");
    const rows = [lead(1, { phoneE164: "+905321234567" }), lead(2)];
    const find = (text: string) => searchRows(rows, text).map((l) => l.id);
    expect(find("532 123")).toEqual(["l1"]);
    expect(find("5321234")).toEqual(["l1"]);
    expect(find("999")).toEqual([]);
    expect(columnById.has("phoneNo")).toBe(false);
    expect(applyFilters(rows, clientFilters(new URLSearchParams("f_phone=no"), "u1"), ctx).map((l) => l.id)).toEqual([
      "l2",
    ]);
    expect(COLUMNS.filter((c) => !c.noCsv && c.csv(rows[0]!, ctx) === "+905321234567").map((c) => c.id)).toEqual([
      "phone",
    ]);
  });
});

describe("sütun gizleme", () => {
  it("gizlenen sütun şeride iner, yan yana olanlar birleşir, sabit sütunlar gizlenmez", () => {
    const cols = COLUMNS.filter((c) => c.group === "lead" && !c.hidden);
    const shape = (hidden: string[]) =>
      columnRuns(cols, hidden).map((r) => (r.kind === "col" ? r.col.id : `[${r.cols.map((c) => c.id).join("+")}]`));
    expect(shape([])).toEqual(["createdAt", "name", "phone", "country", "owner", "email"]);
    expect(shape(["owner", "country", "email"])).toEqual(["createdAt", "name", "phone", "[country+owner+email]"]);
    expect(shape(["name", "createdAt", "bilinmeyen"])).toEqual(shape([]));
  });
});

describe("csv", () => {
  it("BOM, ; ayraç, CRLF, kaçış ve formül enjeksiyonu", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("+90 532")).toBe("'+90 532");
    expect(csvCell('a;"b"')).toBe('"a;""b"""');
    const text = toCsv(
      ["Ad", "Mail"],
      [
        ["X", "✔"],
        ["Y", "✘"],
      ],
    );
    expect(text.startsWith("﻿Ad;Mail\r\n")).toBe(true);
    expect(text).toContain("X;✔\r\nY;✘\r\n");
  });
});

describe("drillDown", () => {
  const F: ReportFilters = { scope: "excel", source: null, campaign: null, from: null, to: null, owner: null };
  const open = (sel: Parameters<typeof drillDownParams>[1]) => {
    const p = drillDownParams(F, sel, "x");
    // contact=… sunucu süzgecidir; burada liste öğesinin özetiyle aynı tanım uygulanır.
    const contact = p.get("contact");
    const rows = applyFilters(searchRows(ROWS, null), clientFilters(p, "u1"), ctx).filter((l) =>
      !contact ? true : contact === "replied" ? l.contact.replied : l.contact.state === contact,
    );
    return rows.map((l) => l.id);
  };
  it("rapor hücresi → listedeki satır sayısı aynı tanımla", () => {
    expect(open({ metric: "mailSent" })).toEqual(["l1"]);
    expect(open({ metric: "neverReached" })).toEqual(["l2", "l3"]);
    expect(open({ metric: "legacyNoContact" })).toEqual(["l4"]);
    expect(open({ metric: "buyers" })).toEqual(["l3"]);
    expect(open({ owner: null, excelOwner: "Enes" })).toEqual(["l2"]);
    expect(open({ timeline: "m0_3", metric: "neverReached" })).toEqual(["l2"]);
    expect(open({ product: 27, within: "proposal" })).toEqual(["l3"]);
    expect(open({ product: 22 })).toEqual([]);
    expect(drillDownParams(F, {}, "").get("scope")).toBe("excel");
  });
});

describe("Sonraki iş süzgeci", () => {
  it("overdue: yalnız en yakın işinin vadesi geçmiş lead'ler", () => {
    const at = (ms: number) =>
      ({
        nextActivity: { id: "a", type: "call", subject: "", dueAt: new Date(ctx.now + ms).toISOString() },
      }) as Partial<LeadListDto>;
    const rows = [lead(1, at(-60_000)), lead(2, at(60_000)), lead(3)];
    const open = (v: string) =>
      applyFilters(rows, clientFilters(new URLSearchParams({ f_next: v }), "u1"), ctx).map((l) => l.id);
    expect(open("overdue")).toEqual(["l1"]);
    expect(open("yes")).toEqual(["l1", "l2"]);
    expect(open("no")).toEqual(["l3"]);
  });

  it("chain: planlı işi yok, zincirin sonraki hatırlatması var; takipsizden ayrı", () => {
    const followUp = { at: new Date(ctx.now + 86_400_000).toISOString(), source: "no_reply" as const, hours: 72 };
    const rows = [lead(1, { followUp }), lead(2)];
    const open = (v: string) =>
      applyFilters(rows, clientFilters(new URLSearchParams({ f_next: v }), "u1"), ctx).map((l) => l.id);
    expect(open("chain")).toEqual(["l1"]);
    expect(open("no")).toEqual(["l2"]);
  });
});
