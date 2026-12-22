/** Toplu işlemin izi (2026-12-22): günlükte tek satır, zaman çizelgesinde "Toplu işlem". Gerçek Express + PGlite. */
import express from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bootSalesPipeline, type SalesPipelineApp } from "../../../bootstrap/salesPipeline";
import { silentLogger } from "../../shared/kernel";
import type { ApiErrorDto, BulkStageResultDto, LeadDetailDto, LeadDto } from "./dto";
import type { ActionLogDto, ActionLogPageDto } from "./dto.actionLog";

let app: SalesPipelineApp;
let server: Server;
let base: string;

const SESSIONS: Record<string, { userId: string; role: string; seesLogs?: boolean }> = {
  rep1: { userId: "rep-1", role: "rep" },
  admin: { userId: "admin", role: "admin" },
  boss: { userId: "boss", role: "admin", seesLogs: true },
};
async function call<T>(who: string, method: string, path: string, body?: unknown) {
  const init: RequestInit = { method, headers: { "content-type": "application/json", "x-test-session": who } };
  if (body !== undefined) init.body = JSON.stringify(body);
  const res = await fetch(base + "/api/pipeline" + path, init);
  return { status: res.status, body: (await res.json()) as T };
}
let n = 0;
/** Yalnız bu testin lead'leri: süzgeçteki `q` ile ayrılır. */
let tag = "";
const newLeads = async (count: number) => {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const r = await call<{ lead: LeadDto }>("rep1", "POST", "/leads", {
      fullName: `${tag} ${++n}`,
      email: `g${n}@toplu.co`,
    });
    ids.push(r.body.lead.id);
  }
  return ids;
};
const logs = async (qs = "") =>
  (await call<ActionLogPageDto>("boss", "GET", `/action-logs?grouped=1&action=${STAGE}&q=${tag}${qs}`)).body;
const members = async (id: string) => (await call<ActionLogDto[]>("boss", "GET", `/action-logs/${id}/bulk`)).body;
const events = async (id: string) => (await call<LeadDetailDto>("admin", "GET", `/leads/${id}`)).body.events;
const STAGE = "stage.changed,stage.undone,lead.assigned,lead.status_changed";
const LOST = { target: "LOST", lostReasonCode: "no_response", lostNote: "Yanıt yok" };
const uuid = () => crypto.randomUUID();

beforeAll(async () => {
  app = await bootSalesPipeline({ logger: silentLogger, memory: true });
  const ex = express();
  ex.use(express.json());
  ex.use((req, _res, next) => {
    (req as express.Request & { session?: unknown }).session = SESSIONS[req.header("x-test-session") ?? ""];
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
beforeEach(() => {
  tag = `T${uuid().slice(0, 8)}`;
});

describe("toplu işlemin izi", () => {
  it("parçalı işlem (50 + 5) tek satırdır; sayfa sınırında bölünmez, açılınca bütün lead'ler gelir", async () => {
    const ids = await newLeads(55);
    const [before, after] = await newLeads(2);
    await call("admin", "POST", `/leads/${before}/stage`, { target: "PROPOSAL" });
    const batchId = uuid();
    for (const leadIds of [ids.slice(0, 50), ids.slice(50)]) {
      const r = await call<BulkStageResultDto>("rep1", "POST", "/bulk/stage", { ...LOST, leadIds, batchId });
      expect(r.body.done).toHaveLength(leadIds.length);
    }
    await call("admin", "POST", `/leads/${after}/stage`, { target: "PROPOSAL" });

    const seen: ActionLogDto[] = [];
    let next: string | null = "";
    do {
      const page: ActionLogPageDto = await logs(`&limit=1${next ? `&before=${encodeURIComponent(next)}` : ""}`);
      seen.push(...page.items);
      next = page.next;
    } while (next);
    expect(seen.map((e) => [e.actorUserId, e.bulkTotal])).toEqual([
      ["admin", undefined],
      ["rep-1", 55],
      ["admin", undefined],
    ]);
    const inside = await members(seen[1]!.id);
    expect(new Set(inside.map((e) => e.leadId))).toEqual(new Set(ids));
    expect(inside[0]!.details).toMatchObject({ from: "NEW", to: "LOST" });

    // Ada göre arama yalnız eşleşen satırı bulur ama işlemin tamamını temsil eder.
    const one = await call<ActionLogPageDto>(
      "boss",
      "GET",
      `/action-logs?grouped=1&q=${encodeURIComponent(inside[0]!.leadName)}&action=stage.changed`,
    );
    expect(one.body.items.map((e) => e.bulkTotal)).toEqual([55]);
    // Gruplama istenmezse (indirme, tek lead'in geçmişi) her lead ayrı satırdır.
    const raw = await call<ActionLogPageDto>("boss", "GET", `/action-logs?q=${tag}&action=stage.changed&limit=500`);
    expect(raw.body.items).toHaveLength(57);
  });

  it("geri alma ayrı tek satırdır; müşteri durumu aşama satırına katılır", async () => {
    const ids = await newLeads(3);
    const batchId = uuid();
    const r = await call<BulkStageResultDto>("admin", "POST", "/bulk/stage", {
      target: "QUALIFIED",
      customerStatus: "interested",
      leadIds: ids,
      batchId,
    });
    // Aynı numara yeniden kullanılsa da geri alma, taşımanın satırına karışmaz.
    await call("admin", "POST", "/bulk/undo", { items: r.body.done, batchId });
    const { items } = await logs();
    expect(items.map((e) => [e.action, e.bulkTotal])).toEqual([
      ["stage.undone", 3],
      ["stage.changed", 3],
    ]);
    const onlyStatus = await call<ActionLogPageDto>(
      "boss",
      "GET",
      `/action-logs?grouped=1&q=${tag}&action=lead.status_changed`,
    );
    expect(onlyStatus.body.items.map((e) => e.bulkTotal)).toEqual([3, 3]);
  });

  it("sorumlu değişikliği tek satırdır; numara verilmezse istek tek işlem sayılır", async () => {
    const ids = await newLeads(3);
    await call("admin", "POST", "/bulk/assign", { leadIds: ids, toUserId: null });
    const { items } = await logs();
    expect(items.map((e) => [e.action, e.bulkTotal])).toEqual([["lead.assigned", 3]]);
    expect((await members(items[0]!.id)).map((e) => e.details["from"])).toEqual(["rep-1", "rep-1", "rep-1"]);
  });

  it("numarasız eski kayıtlar: kısa arayla yazılanlar birleşir, uzun ara ve başka kişi ayrılır", async () => {
    const at = Date.parse("2026-12-22T09:00:00Z");
    const row = (seconds: number, actor: string) =>
      app.db.query(
        `INSERT INTO user_action_logs
           (id, occurred_at, actor_user_id, action, lead_id, lead_name, target_type, target_id, target_label, result, details)
         VALUES ($1, $2, $3, 'stage.changed', $4::uuid, $5, 'lead', $4::text, $5, 'ok', $6::jsonb)`,
        [
          uuid(),
          new Date(at + seconds * 1000),
          actor,
          uuid(),
          `${tag} eski`,
          JSON.stringify({ from: "NEW", to: "LOST", bulk: true }),
        ],
      );
    // 0–180 sn: ardışık aralar 2 dakikadan kısa; 900 sn: yeni işlem.
    for (const s of [0, 90, 180, 900]) await row(s, "rep-1");
    await row(91, "rep-2");
    const { items } = await logs();
    expect(items.map((e) => [e.actorUserId, e.bulkTotal])).toEqual([
      ["rep-1", 1],
      ["rep-1", 3],
      ["rep-2", 1],
    ]);
  });

  it("zaman çizelgesi: toplu değişiklik işaretlidir, tekli değildir; numarasız eski kayıt da eşlenir", async () => {
    const [bulk, single, old] = (await newLeads(3)) as [string, string, string];
    await call("admin", "POST", "/bulk/stage", { target: "PROPOSAL", leadIds: [bulk], batchId: uuid() });
    for (const id of [single, old]) await call("admin", "POST", `/leads/${id}/stage`, { target: "PROPOSAL" });
    const marked = async (id: string) => (await events(id)).filter((e) => e.bulk).map((e) => e.stageCode);
    expect(await marked(bulk)).toContain("PROPOSAL");
    expect(await marked(bulk)).not.toContain("NEW");
    expect(await marked(single)).toEqual([]);
    const who = async (id: string) =>
      (await events(id)).filter((e) => e.stageCode === "PROPOSAL").map((e) => [e.actorUserId, e.behalfOf]);
    // Yapan yönetici olarak kalır; lead'in sorumlusu yanına yazılır.
    expect(await who(bulk)).toEqual([["admin", "rep-1"]]);

    const last = (await events(old)).find((e) => e.stageCode === "PROPOSAL")!;
    await app.db.query(
      `INSERT INTO user_action_logs (id, occurred_at, actor_user_id, action, lead_id, target_type, target_id, details)
       VALUES ($1, $2, 'admin', 'stage.changed', $3::uuid, 'lead', $3::text, '{"to":"PROPOSAL","bulk":true}'::jsonb)`,
      [uuid(), new Date(Date.parse(last.occurredAt) + 400), old],
    );
    expect(await marked(old)).toContain("PROPOSAL");
    // Eski kayıtta o anki sorumlu yok: lead'in şimdiki sorumlusu.
    expect(await who(old)).toEqual([["admin", "rep-1"]]);
  });

  it("başkasının lead'leri: yapan değişmez, sorumlu ayrıca döner; karışık seçimde yalnız lead başına", async () => {
    const ids = await newLeads(3);
    const stage = (who: string, leadIds: string[], target: string) =>
      call<BulkStageResultDto>(who, "POST", "/bulk/stage", { ...LOST, target, leadIds, batchId: uuid() });
    const heads = async () => (await logs()).items.map((e) => [e.action, e.actorUserId, e.behalfOf]);

    const r = await stage("admin", ids, "PROPOSAL");
    await call("admin", "POST", "/bulk/undo", { items: r.body.done, batchId: uuid() });
    expect(await heads()).toEqual([
      ["stage.undone", "admin", "rep-1"],
      ["stage.changed", "admin", "rep-1"],
    ]);
    // Sorumlu sonradan değişse de kayıt o anki sorumluyu gösterir.
    await call("admin", "POST", `/leads/${ids[0]}/assign`, { toUserId: null });
    expect((await heads()).slice(1)).toEqual([
      ["stage.undone", "admin", "rep-1"],
      ["stage.changed", "admin", "rep-1"],
    ]);

    await stage("admin", ids, "PROPOSAL");
    const mixed = (await logs()).items[0]!;
    expect([mixed.bulkTotal, mixed.behalfOf]).toEqual([3, undefined]);
    expect((await members(mixed.id)).map((e) => e.behalfOf).filter(Boolean)).toEqual(["rep-1", "rep-1"]);

    await stage("rep1", ids.slice(1), "LOST");
    expect((await heads())[0]).toEqual(["stage.changed", "rep-1", undefined]);
  });

  it("lead listesi de günlüğü görme izni ister; toplu olmayan ya da geçersiz kimlik boş döner", async () => {
    const denied = await call<ApiErrorDto>("admin", "GET", `/action-logs/${uuid()}/bulk`);
    expect([denied.status, denied.body.code]).toEqual([403, "logs.forbidden"]);
    expect(await members(uuid())).toEqual([]);
    expect(await members("yok")).toEqual([]);
  });
});
