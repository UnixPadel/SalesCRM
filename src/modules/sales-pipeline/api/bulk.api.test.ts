/** Toplu işlem uçları (2026-12-22): rol, zorunlu alanlar, geri al. Gerçek Express + PGlite. */
import express from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootSalesPipeline, type SalesPipelineApp } from "../../../bootstrap/salesPipeline";
import { silentLogger } from "../../shared/kernel";
import type { ApiErrorDto, BulkResultDto, BulkStageResultDto, LeadDto } from "./dto";

let app: SalesPipelineApp;
let server: Server;
let base: string;

const SESSIONS: Record<string, { userId: string; role: string }> = {
  rep1: { userId: "rep-1", role: "rep" },
  rep2: { userId: "rep-2", role: "rep" },
  admin: { userId: "admin", role: "admin" },
  viewer: { userId: "viewer", role: "viewer" },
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
let n = 0;
const newLead = async (who = "rep1") =>
  (await call<{ lead: LeadDto }>(who, "POST", "/leads", { fullName: `Toplu ${++n}`, email: `t${n}@toplu.co` })).body
    .lead.id;
const read = async (id: string) => (await call<{ lead: LeadDto }>("admin", "GET", `/leads/${id}`)).body.lead;

beforeAll(async () => {
  app = await bootSalesPipeline({ logger: silentLogger, memory: true });
  const ex = express();
  ex.use(express.json());
  ex.use((req, _res, next) => {
    const key = req.header("x-test-session");
    (req as express.Request & { session?: unknown }).session = key ? SESSIONS[key] : undefined;
    next();
  });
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

const LOST = { target: "LOST", lostReasonCode: "no_response", lostNote: "Yanıt yok" };

describe("toplu işlem uçları", () => {
  it("oturumsuz 401, görüntüleyici 403", async () => {
    const id = await newLead();
    for (const path of ["/bulk/stage", "/bulk/status", "/bulk/undo", "/bulk/assign"]) {
      expect((await call(null, "POST", path, {})).status).toBe(401);
      const r = await call<ApiErrorDto>("viewer", "POST", path, { ...LOST, leadIds: [id], toUserId: null });
      expect([r.status, r.body.code]).toEqual([403, "read_only"]);
    }
    expect((await read(id)).currentStage).toBe("NEW");
  });

  it("satışçıya açıklama zorunlu, yönetici muaf", async () => {
    const id = await newLead();
    const rep = await call<ApiErrorDto>("rep1", "POST", "/bulk/stage", { ...LOST, lostNote: "", leadIds: [id] });
    expect([rep.status, rep.body.code]).toEqual([422, "stage.note_required"]);
    const admin = await call<BulkStageResultDto>("admin", "POST", "/bulk/stage", {
      ...LOST,
      lostNote: "",
      leadIds: [id],
    });
    expect([admin.status, admin.body.done.length]).toEqual([200, 1]);
    expect((await read(id)).currentStage).toBe("LOST");
  });

  it("Kaybedildi yapar, başkasınınkini atlar, geri alır", async () => {
    const a = await newLead();
    const b = await newLead();
    const other = await newLead("rep2");
    const r = await call<BulkStageResultDto>("rep1", "POST", "/bulk/stage", { ...LOST, leadIds: [a, b, other] });
    expect(r.status).toBe(200);
    expect(r.body.done.map((d) => d.leadId)).toEqual([a, b]);
    expect(r.body.skipped).toEqual([{ leadId: other, code: "lead.forbidden" }]);
    const u = await call<BulkResultDto>("rep1", "POST", "/bulk/undo", { items: r.body.done });
    expect(u.body).toEqual({ done: [a, b], skipped: [] });
    expect((await read(a)).currentStage).toBe("NEW");
  });

  it("müşteri durumu: aşamayı da taşır; aşaması değişmeyen lead de geri alınır", async () => {
    const a = await newLead();
    const b = await newLead();
    await call("admin", "POST", "/bulk/stage", { target: "PROPOSAL", leadIds: [b] });
    const r = await call<BulkStageResultDto>("admin", "POST", "/bulk/status", {
      status: "interested",
      leadIds: [a, b],
    });
    expect([r.status, r.body.skipped]).toEqual([200, []]);
    expect(await read(a)).toMatchObject({ currentStage: "QUALIFIED", customerStatus: "interested" });
    expect(await read(b)).toMatchObject({ currentStage: "PROPOSAL", customerStatus: "interested" });
    const u = await call<BulkResultDto>("admin", "POST", "/bulk/undo", { items: r.body.done });
    expect(u.body).toEqual({ done: [a, b], skipped: [] });
    expect(await read(a)).toMatchObject({ currentStage: "NEW", customerStatus: null });
    expect(await read(b)).toMatchObject({ currentStage: "PROPOSAL", customerStatus: null });
  });

  it("geçersiz istekler reddedilir", async () => {
    const id = await newLead();
    const code = async (path: string, body: unknown) =>
      (await call<ApiErrorDto>("admin", "POST", path, body)).body.code;
    expect(await code("/bulk/stage", { ...LOST, target: "YOK", leadIds: [id] })).toBe("stage.unknown");
    expect(await code("/bulk/stage", { ...LOST, target: "WON", leadIds: [id] })).toBe("bulk.target");
    expect(await code("/bulk/stage", LOST)).toBe("bulk.empty");
    expect(await code("/bulk/status", { leadIds: [id] })).toBe("lead.customer_status");
    expect(await code("/bulk/undo", { items: [null, { leadId: id }] })).toBe("bulk.empty");
    expect(await code("/bulk/assign", { leadIds: [id] })).toBe("bulk.owner_required");
  });

  it("sorumlu değiştirme yalnız yöneticide", async () => {
    const id = await newLead();
    const rep = await call<ApiErrorDto>("rep1", "POST", "/bulk/assign", { leadIds: [id], toUserId: "rep-2" });
    expect([rep.status, rep.body.code]).toEqual([403, "admin_only"]);
    const r = await call<BulkResultDto>("admin", "POST", "/bulk/assign", { leadIds: [id], toUserId: "rep-2" });
    expect(r.body).toEqual({ done: [id], skipped: [] });
    expect((await read(id)).assignedUserId).toBe("rep-2");
  });
});
