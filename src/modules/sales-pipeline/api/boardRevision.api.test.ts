/** Pano revizyonu (2026-12-01, ADR-0017): aşama adları, müşteri durumu → pano, eskileri katlama. Gerçek Express + PGlite. */
import express from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootSalesPipeline, type SalesPipelineApp } from "../../../bootstrap/salesPipeline";
import { silentLogger } from "../../shared/kernel";
import type { ApiErrorDto, BoardDto, LeadDto, ReferenceDto } from "./dto";
import type { CustomerStatusResultDto, LogContactResultDto } from "./dto.contact";

let app: SalesPipelineApp;
let server: Server;
let base: string;

const SESSIONS: Record<string, { userId: string; role: string }> = {
  rep1: { userId: "rep-1", role: "rep" },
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
const newLead = async (email: string) =>
  (await call<{ lead: LeadDto }>("rep1", "POST", "/leads", { fullName: "Yetki Deneme", email })).body.lead.id;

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

describe("pano revizyonu", () => {
  it("reference: yeni aşama adları ve durum → aşama kuralı", async () => {
    const ref = (await call<ReferenceDto>("rep1", "GET", "/reference")).body;
    expect(ref.stages.map((s) => s.nameTr)).toEqual([
      "Yeni lead",
      "İletişim kuruldu",
      "Üzerinde çalışılıyor",
      "Sıcak lead",
      "Kazanıldı",
      "Kaybedildi",
    ]);
    expect(ref.contactRules.statusStages).toEqual({
      interested: "QUALIFIED",
      project_phase: "QUALIFIED",
      collecting_prices: "QUALIFIED",
      buyer_ready: "QUALIFIED",
    });
  });

  it("selam verdik: aşama göndermeden ilk temas İletişim kuruldu'ya taşır", async () => {
    const id = await newLead("selam@y.co");
    const r = await call<LogContactResultDto>("rep1", "POST", `/leads/${id}/contacts`, {
      type: "whatsapp",
      outcome: "awaiting_reply",
    });
    expect(r.status).toBe(201);
    expect(r.body.lead.currentStage).toBe("CONTACTED");
  });

  it("PUT customer-status: applyStage ile Üzerinde çalışılıyor (temas yoksa 422); applyStage: false aşamaya dokunmaz", async () => {
    const id = await newLead("durum@y.co");
    const noContact = await call<ApiErrorDto>("rep1", "PUT", `/leads/${id}/customer-status`, {
      status: "interested",
      applyStage: true,
    });
    expect([noContact.status, noContact.body.code]).toEqual([422, "stage.contact_required"]);

    const moved = await call<CustomerStatusResultDto>("rep1", "PUT", `/leads/${id}/customer-status`, {
      status: "interested",
      applyStage: true,
      contact: { type: "call" },
    });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ currentStage: "QUALIFIED", customerStatus: "interested" });
    expect(moved.body.stageChange).toMatchObject({ from: "NEW", to: "QUALIFIED" });

    // Excel içe aktarma `false` gönderir: durum aşama üretmez (D10).
    const other = await newLead("excel@y.co");
    const plain = await call<CustomerStatusResultDto>("rep1", "PUT", `/leads/${other}/customer-status`, {
      status: "buyer_ready",
      applyStage: false,
    });
    expect(plain.body).toMatchObject({ currentStage: "NEW", customerStatus: "buyer_ready", stageChange: null });
  });

  it("PUT customer-status: applyStage yoksa (eski ekran) taşıyacak durum yazılmaz; taşımayan durum yazılır", async () => {
    const id = await newLead("eski@y.co");
    await call("rep1", "POST", `/leads/${id}/contacts`, { type: "whatsapp", outcome: "awaiting_reply" });
    for (const status of ["interested", "project_phase", "collecting_prices", "buyer_ready"]) {
      const old = await call<ApiErrorDto>("rep1", "PUT", `/leads/${id}/customer-status`, { status });
      expect([old.status, old.body.code]).toEqual([422, "status.page_outdated"]);
      // Eski ekranın sözlüğünde kod yok: sunucu metni görünür.
      expect(JSON.stringify(old.body)).toContain("Sayfayı yenileyin (F5)");
    }
    const { lead } = (await call<{ lead: LeadDto }>("rep1", "GET", `/leads/${id}`)).body;
    expect(lead).toMatchObject({ currentStage: "CONTACTED", customerStatus: null });

    for (const status of ["not_interested", null]) {
      const ok = await call<CustomerStatusResultDto>("rep1", "PUT", `/leads/${id}/customer-status`, { status });
      expect([ok.status, ok.body.customerStatus, ok.body.currentStage]).toEqual([200, status, "CONTACTED"]);
    }

    // Lead zaten Üzerinde çalışılıyor'daysa taşınacak yer yok: eski ekran da yazar.
    const move = { status: "interested", applyStage: true };
    await call("rep1", "PUT", `/leads/${id}/customer-status`, move);
    const ahead = await call<CustomerStatusResultDto>("rep1", "PUT", `/leads/${id}/customer-status`, {
      status: "project_phase",
    });
    expect(ahead.body).toMatchObject({ currentStage: "QUALIFIED", customerStatus: "project_phase", stageChange: null });
  });

  it("Geri al: aşama döner, önceki olumlu durum applyStage: false ile yazılır ve lead yeniden taşınmaz", async () => {
    const id = await newLead("geri@y.co");
    await call("rep1", "POST", `/leads/${id}/contacts`, { type: "whatsapp", outcome: "awaiting_reply" });
    const put = (status: string, applyStage: boolean) =>
      call<CustomerStatusResultDto>("rep1", "PUT", `/leads/${id}/customer-status`, { status, applyStage });
    await put("interested", false);
    expect((await put("project_phase", true)).body.currentStage).toBe("QUALIFIED");
    expect((await call("rep1", "POST", `/leads/${id}/undo`)).status).toBe(200);
    expect((await put("interested", false)).body).toMatchObject({
      currentStage: "CONTACTED",
      customerStatus: "interested",
      stageChange: null,
    });
  });

  it("GET /board: katlama bilgisi; old=1 ile uygulanmaz", async () => {
    const folded = (await call<BoardDto>("admin", "GET", "/board")).body.fold;
    expect(folded).toMatchObject({ applied: true, closedDays: 30 });
    const all = (await call<BoardDto>("admin", "GET", "/board?old=1")).body.fold;
    expect(all).toMatchObject({ applied: false, hiddenClosed: {} });
  });
});
