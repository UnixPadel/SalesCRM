/**
 * Liste uçları kesilmez (2026-12-29): Lead Listesi süzgeci, sıralamayı ve sayımı kendisi yapar; sunucu en yeni 2.000
 * lead'de kesince "Sorumlu" süzgeci eski lead'leri göstermiyordu. Gerçek Express + PGlite.
 */
import express from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootSalesPipeline, type SalesPipelineApp } from "../../../bootstrap/salesPipeline";
import { silentLogger } from "../../shared/kernel";
import type { LeadListDto, PersonSummaryDto } from "./dto";

let app: SalesPipelineApp;
let server: Server;
let base: string;

const SESSIONS: Record<string, { userId: string; role: string }> = {
  rep1: { userId: "rep-1", role: "rep" },
  admin: { userId: "admin", role: "admin" },
};
const get = async <T>(who: string, path: string) =>
  (await (await fetch(base + "/api/pipeline" + path, { headers: { "x-test-session": who } })).json()) as T;

const NEW = 2100;
const OLD = 30;
const TOTAL = NEW + OLD;

beforeAll(async () => {
  app = await bootSalesPipeline({ logger: silentLogger, memory: true });
  await app.db.query(
    `INSERT INTO persons (id, full_name, email_normalized)
     SELECT gen_random_uuid(), 'Kişi ' || g, 'p' || g || '@example.com' FROM generate_series(1, ${TOTAL}) g`,
  );
  // İlk 30 kişi eski form lead'i (2025), kalanı yeni; eski ve yeni lead'ler rep-1, rep-2 ve havuza bölünür.
  await app.db.query(
    `INSERT INTO leads (id, source, person_id, full_name, email, current_stage, assigned_user_id, created_at)
     SELECT gen_random_uuid(), CASE WHEN g <= ${OLD} THEN 'campaign_sheet' ELSE 'meta_form' END, p.id, p.full_name,
            p.email_normalized, 'NEW', (ARRAY['rep-1', 'rep-2', NULL])[g % 3 + 1],
            CASE WHEN g <= ${OLD} THEN timestamptz '2025-06-01' ELSE timestamptz '2026-05-01' END + g * interval '1 minute'
       FROM generate_series(1, ${TOTAL}) g JOIN persons p ON p.email_normalized = 'p' || g || '@example.com'`,
  );
  const ex = express();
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
}, 60_000);
afterAll(async () => {
  server.close();
  await app.close();
});

const oldOf = (rows: readonly LeadListDto[]) => rows.filter((l) => l.source === "campaign_sheet").length;

describe("liste uçları kesilmez", () => {
  it("/leads: 2.000'i aşan listede en eski lead'ler de gelir; istenen limit yine uygulanır", async () => {
    const all = await get<LeadListDto[]>("admin", "/leads");
    expect(all).toHaveLength(TOTAL);
    expect(oldOf(all)).toBe(OLD);
    expect(await get<LeadListDto[]>("admin", "/leads?limit=5")).toHaveLength(5);
  });

  it("/leads: Hiç ulaşılmamış, Takipsiz ve ilk yanıt süzgeci de bütün lead'lere bakar", async () => {
    for (const q of ["contact=never", "rotting=1"]) {
      expect(await get<LeadListDto[]>("admin", `/leads?${q}`), q).toHaveLength(TOTAL);
    }
    // İlk yanıt raporu eski aktarımı saymaz (`isLegacyImport`).
    expect(await get<LeadListDto[]>("admin", "/leads?rsp=waiting")).toHaveLength(NEW);
  });

  it("/leads: sorumlunun bütün lead'leri = yalnız eski + eskiler hariç; satışçı yalnız kendini ve havuzu görür", async () => {
    const mine = async (q = "") =>
      (await get<LeadListDto[]>("rep1", `/leads${q}`)).filter((l) => l.assignedUserId === "rep-1").length;
    const all = await mine();
    expect(all).toBe(TOTAL / 3);
    expect(await mine("?source=campaign_sheet")).toBe(OLD / 3);
    expect(await mine("?source=meta_form")).toBe(all - OLD / 3);
    const owners = new Set((await get<LeadListDto[]>("rep1", "/leads")).map((l) => l.assignedUserId));
    expect(owners).toEqual(new Set(["rep-1", null]));
  });

  it("/persons: bütün kişiler lead'leriyle gelir", async () => {
    const people = await get<PersonSummaryDto[]>("admin", "/persons");
    expect(people).toHaveLength(TOTAL);
    expect(people.every((p) => p.leads.length === 1 && p.leads[0]!.personId === p.person.id)).toBe(true);
  });
});
