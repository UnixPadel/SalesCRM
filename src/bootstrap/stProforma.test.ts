/**
 * UnixPadelST proforma işareti uçları: gerçek Express + PGlite, bellekte ST sipariş tablosu (kişisel veri yok).
 * Bağ, yetki (sorumlu / yönetici / görüntüleyici / başka satışçı), sahip süzgeci, koşullu işaret, hata dayanıklılığı.
 */
import express from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { silentLogger } from "../modules/shared/kernel";
import type { ApiErrorDto, LeadDto } from "../modules/sales-pipeline/api/dto";
import type {
  StProformaOrderDto,
  StProformaOrdersDto,
  StProformaSentDto,
} from "../modules/sales-pipeline/api/dto.stProforma";
import { actorFromSession, bootSalesPipeline, type SalesPipelineApp, type SessionLike } from "./salesPipeline";
import {
  ST_PROFORMA_MAX,
  createStProformaRouter,
  stDateTime,
  stIso,
  stLinkOfLead,
  type StOrderStore,
  type StProformaMark,
} from "./stProforma";

const NOW = new Date("2026-12-10T09:30:00Z");

interface Row extends StProformaOrderDto {
  musteriId: number;
  ownerUserId: number;
  state: "Bekliyor" | "Gonderildi";
  sentBy: number | null;
  sentAt: string | null;
}

class MemoryOrders implements StOrderStore {
  rows: Row[] = [];
  events: { orderId: number; userId: number | null; at: string }[] = [];
  failing = false;
  add(id: number, musteriId: number, ownerUserId: number, kind: "order" | "quote" = "order") {
    this.rows.push({
      id,
      no: `${kind === "order" ? "S" : "T"}TEST${id}`,
      kind,
      waitingSince: "2026-12-08T10:00:00Z",
      musteriId,
      ownerUserId,
      state: "Bekliyor",
      sentBy: null,
      sentAt: null,
    });
  }
  private waiting = (musteriId: number, owner: number | null) =>
    this.rows.filter(
      (r) => r.musteriId === musteriId && r.state === "Bekliyor" && (owner === null || r.ownerUserId === owner),
    );
  listWaitingProforma = async (musteriId: number, owner: number | null) => {
    if (this.failing) throw new Error("Unknown column 'ProformaGonderim'");
    return this.waiting(musteriId, owner).map(({ id, no, kind, waitingSince }) => ({ id, no, kind, waitingSince }));
  };
  markProformaSent = async (m: StProformaMark) => {
    if (this.failing) throw new Error("connection lost");
    const row = this.waiting(m.musteriId, m.ownerUserId).find((r) => r.id === m.orderId);
    if (!row) return false;
    row.state = "Gonderildi";
    row.sentBy = m.userId;
    row.sentAt = stDateTime(m.at);
    this.events.push({ orderId: row.id, userId: m.userId, at: row.sentAt });
    return true;
  };
}

let app: SalesPipelineApp;
let server: Server;
let base: string;
let store: MemoryOrders;

// ST kullanıcı kimliği sayısaldır (KullaniciID); yerel hesapların ST'de karşılığı yoktur.
const SESSIONS: Record<string, SessionLike> = {
  rep32: { userId: "32", role: "rep" },
  rep41: { userId: "41", role: "rep" },
  admin: { userId: "7", role: "admin" },
  localAdmin: { userId: "admin", role: "admin" },
  viewer: { userId: "9", role: "viewer" },
};

async function call<T>(who: string | null, method: string, path: string, body?: unknown) {
  const init: RequestInit = {
    method,
    headers: { "content-type": "application/json", ...(who ? { "x-test-session": who } : {}) },
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  const res = await fetch(base + "/api/pipeline" + path, init);
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : undefined) as T };
}

let seq = 0;
/** rep32'nin lead'i; `musteriId` verilirse ST müşterisine bağlanır. */
async function newLead(musteriId?: number): Promise<string> {
  const r = await call<{ lead: LeadDto }>("rep32", "POST", "/leads", {
    fullName: "Proforma Deneme",
    email: `proforma${++seq}@ornek.test`,
  });
  const id = r.body.lead.id;
  if (musteriId !== undefined) {
    await app.db.query(
      "INSERT INTO st_customer_links (lead_id, musteri_id, created, linked_at) VALUES ($1, $2, false, $3)",
      [id, musteriId, NOW.toISOString()],
    );
  }
  return id;
}
const orders = (who: string, leadId: string) =>
  call<StProformaOrdersDto>(who, "GET", `/leads/${leadId}/st-proforma-orders`);
const mark = (who: string | null, leadId: string, orderIds: unknown) =>
  call<StProformaSentDto & ApiErrorDto>(who, "POST", `/leads/${leadId}/st-proforma-sent`, { orderIds });

beforeAll(async () => {
  app = await bootSalesPipeline({ logger: silentLogger, memory: true });
  store = new MemoryOrders();
  const ex = express();
  ex.use(express.json());
  ex.use((req, _res, next) => {
    const key = req.header("x-test-session");
    (req as express.Request & { session?: unknown }).session = key ? SESSIONS[key] : undefined;
    next();
  });
  ex.use(
    "/api/pipeline",
    createStProformaRouter({
      db: app.db,
      store,
      logger: silentLogger,
      actorOf: (req) => actorFromSession((req as express.Request & { session?: SessionLike }).session),
      now: () => NOW,
    }),
  );
  ex.use("/api/pipeline", app.router);
  await new Promise<void>((resolve) => {
    server = ex.listen(0, () => resolve());
  });
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
});
afterAll(async () => {
  server.close();
  await app.close();
});
beforeEach(() => {
  store.rows = [];
  store.events = [];
  store.failing = false;
});

describe("yardımcılar", () => {
  it("ST saati saat dilimsiz UTC metnidir; okurken ISO'ya döner", () => {
    expect(stDateTime(NOW)).toBe("2026-12-10 09:30:00");
    expect(stIso("2026-12-08 10:00:00")).toBe("2026-12-08T10:00:00Z");
    expect(stIso(null)).toBeNull();
    expect(stIso("bozuk")).toBeNull();
  });

  it("lead'in ST müşterisi: bağ tablosu, yoksa ST'den gelmiş lead'in kimliği; bağsız ve bilinmeyen lead", async () => {
    const linked = await newLead(501);
    expect(await stLinkOfLead(app.db, linked)).toEqual({ musteriId: 501, assignedUserId: "32" });
    const imported = await newLead();
    await app.db.query("UPDATE leads SET platform_lead_id = 'mysql:musteri:77' WHERE id = $1", [imported]);
    expect((await stLinkOfLead(app.db, imported))?.musteriId).toBe(77);
    expect((await stLinkOfLead(app.db, await newLead()))?.musteriId).toBeNull();
    expect(await stLinkOfLead(app.db, "00000000-0000-4000-8000-000000000000")).toBeNull();
    expect(await stLinkOfLead(app.db, "uuid-degil")).toBeNull();
  });
});

describe("GET /leads/:id/st-proforma-orders", () => {
  it("oturum yoksa 401, lead yoksa 404", async () => {
    const id = await newLead(502);
    expect((await call(null, "GET", `/leads/${id}/st-proforma-orders`)).status).toBe(401);
    expect((await orders("rep32", "00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });

  it("ST müşterisine bağlı olmayan lead'de soru sorulmaz (boş liste)", async () => {
    const id = await newLead();
    store.add(1, 503, 32);
    expect((await orders("rep32", id)).body.orders).toEqual([]);
  });

  it("sorumlu yalnız kendi siparişini, yönetici müşterinin bütün bekleyenlerini görür; tutar dönmez", async () => {
    const id = await newLead(504);
    store.add(10, 504, 32);
    store.add(11, 504, 41, "quote");
    store.add(12, 999, 32); // başka müşteri
    const rep = await orders("rep32", id);
    expect(rep.status).toBe(200);
    expect(rep.body.orders).toEqual([{ id: 10, no: "STEST10", kind: "order", waitingSince: "2026-12-08T10:00:00Z" }]);
    expect((await orders("admin", id)).body.orders.map((o) => o.id)).toEqual([10, 11]);
  });

  it("başka satışçı ve görüntüleyici boş liste alır", async () => {
    const id = await newLead(505);
    store.add(20, 505, 32);
    expect((await orders("rep41", id)).body.orders).toEqual([]);
    expect((await orders("viewer", id)).body.orders).toEqual([]);
  });

  it("ST okunamazsa (eski sürüm, bağlantı yok) boş liste döner; pencere engellenmez", async () => {
    const id = await newLead(506);
    store.add(30, 506, 32);
    store.failing = true;
    const r = await orders("rep32", id);
    expect(r.status).toBe(200);
    expect(r.body.orders).toEqual([]);
  });
});

describe("POST /leads/:id/st-proforma-sent", () => {
  it("sorumlu kendi siparişini işaretler: kişi, zaman ve olay yazılır; ikinci istek işaretlemez", async () => {
    const id = await newLead(601);
    store.add(40, 601, 32);
    const first = await mark("rep32", id, [40]);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ marked: [40], failed: [] });
    expect(store.rows[0]).toMatchObject({ state: "Gonderildi", sentBy: 32, sentAt: "2026-12-10 09:30:00" });
    expect(store.events).toEqual([{ orderId: 40, userId: 32, at: "2026-12-10 09:30:00" }]);
    expect((await mark("rep32", id, [40])).body).toEqual({ marked: [], failed: [40] });
    expect(store.events).toHaveLength(1);
    expect((await orders("rep32", id)).body.orders).toEqual([]);
  });

  it("satışçı başkasının ya da başka müşterinin siparişini işaretleyemez; yönetici işaretler", async () => {
    const id = await newLead(602);
    store.add(50, 602, 41);
    store.add(51, 999, 32);
    expect((await mark("rep32", id, [50, 51])).body).toEqual({ marked: [], failed: [50, 51] });
    expect(store.events).toHaveLength(0);
    expect((await mark("admin", id, [50])).body).toEqual({ marked: [50], failed: [] });
    expect(store.rows[0]).toMatchObject({ state: "Gonderildi", sentBy: 7 });
  });

  it("ST'de karşılığı olmayan yönetici hesabı işaretler; işaretleyen boş kalır", async () => {
    const id = await newLead(603);
    store.add(60, 603, 32);
    expect((await mark("localAdmin", id, [60])).body.marked).toEqual([60]);
    expect(store.events[0]).toMatchObject({ orderId: 60, userId: null });
  });

  it("başka satışçı, görüntüleyici ve bağsız lead 403; oturumsuz 401; hiçbir şey yazılmaz", async () => {
    const id = await newLead(604);
    store.add(70, 604, 32);
    for (const who of ["rep41", "viewer"]) {
      const r = await mark(who, id, [70]);
      expect(r.status).toBe(403);
      expect(r.body.code).toBe("lead.forbidden");
    }
    expect((await mark("rep32", await newLead(), [70])).status).toBe(403);
    expect((await mark(null, id, [70])).status).toBe(401);
    expect(store.rows[0]?.state).toBe("Bekliyor");
  });

  it("geçersiz seçim 422: boş, sayı değil, çok fazla", async () => {
    const id = await newLead(605);
    for (const bad of [
      [],
      undefined,
      ["40"],
      [0],
      [1.5],
      Array.from({ length: ST_PROFORMA_MAX + 1 }, (_, i) => i + 1),
    ]) {
      const r = await mark("rep32", id, bad);
      expect(r.status).toBe(422);
      expect(r.body.code).toBe("st_proforma.invalid");
    }
  });

  it("ST yazılamazsa sipariş işaretlenemeyenler arasında döner (200)", async () => {
    const id = await newLead(606);
    store.add(80, 606, 32);
    store.failing = true;
    const r = await mark("rep32", id, [80]);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ marked: [], failed: [80] });
  });
});
