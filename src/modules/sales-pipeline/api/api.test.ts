/** API testleri: gerçek Express + PGlite; oturum sahte middleware ile verilir. */
import express from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { actorFromSession, bootSalesPipeline, type SalesPipelineApp } from "../../../bootstrap/salesPipeline";
import { silentLogger } from "../../shared/kernel";
import { RecordingNtfyTransport } from "../application";
import type {
  ActivityDto,
  ApiErrorDto,
  BoardDto,
  LeadDetailDto,
  LeadDto,
  LeadListDto,
  LostCheckReportDto,
  NotificationsDto,
  NtfyStatusDto,
  OrganizationDto,
  OrganizationSummaryDto,
  PoolDistributeResultDto,
  PersonSummaryDto,
  ReferenceDto,
  ReportDto,
  ResponseReportDto,
  TeamReportDto,
  SearchDto,
  TodayDto,
  VacationListDto,
  VacationStatusDto,
} from "./dto";

let app: SalesPipelineApp;
let server: Server;
let base: string;
/** Gerçek ntfy sunucusuna istek gitmez. */
const ntfySent = new RecordingNtfyTransport();

const SESSIONS: Record<string, { userId: string; role: string }> = {
  rep1: { userId: "rep-1", role: "rep" },
  rep2: { userId: "rep-2", role: "rep" },
  admin: { userId: "admin", role: "admin" },
  viewer: { userId: "viewer", role: "viewer" },
};

async function call<T>(
  who: string | null,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: T }> {
  const init: RequestInit = {
    method,
    headers: { "content-type": "application/json", ...(who ? { "x-test-session": who } : {}) },
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  const res = await fetch(base + path, init);
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : undefined) as T };
}

beforeAll(async () => {
  app = await bootSalesPipeline({
    logger: silentLogger,
    memory: true,
    env: { NTFY_ENABLED: "1", NTFY_BASE_URL: "https://ntfy.sh" },
    ntfyTransport: ntfySent,
  });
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

describe("GET /reference", () => {
  it("oturumsuz 401; aşamalar, nedenler, sorular, para birimleri", async () => {
    expect((await call(null, "GET", "/api/pipeline/reference")).status).toBe(401);
    const { status, body } = await call<ReferenceDto>("rep1", "GET", "/api/pipeline/reference");
    expect(status).toBe(200);
    expect(body.stages.map((s) => s.code)).toEqual(["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL", "WON", "LOST"]);
    expect(body.lostReasons.length).toBeGreaterThan(5);
    expect(body.qualificationQuestions).toEqual(["budget_approved", "site_known", "install_within_12m"]);
    expect(body.currencies).toContain("EUR");
    expect(body.undoWindowMinutes).toBe(10);
  });
});

describe("lead akışı: oluştur → aşama → geri al → kazan", () => {
  let id: string;

  it("POST /leads doğrular ve oluşturur (201); görüntüleyici yazamaz (403)", async () => {
    const bad = await call<ApiErrorDto>("rep1", "POST", "/api/pipeline/leads", { fullName: "" });
    expect(bad.status).toBe(422);
    expect(bad.body.code).toBe("lead.name_required");
    expect((await call("viewer", "POST", "/api/pipeline/leads", { fullName: "X", email: "x@y.co" })).status).toBe(403);
    const ok = await call<{ lead: LeadDto; created: boolean }>("rep1", "POST", "/api/pipeline/leads", {
      fullName: "Mehmet Kaya",
      email: "Mehmet@Example.com",
      phone: "0533 111 22 33",
      country: "tr",
      company: "Kaya Spor",
      productInterest: "Panoramik",
    });
    expect(ok.status).toBe(201);
    expect(ok.body.created).toBe(true);
    expect(ok.body.lead).toMatchObject({
      email: "mehmet@example.com",
      phoneE164: "+905331112233",
      country: "TR",
      assignedUserId: "rep-1",
      currentStage: "NEW",
    });
    expect(typeof ok.body.lead.createdAt).toBe("string");
    id = ok.body.lead.id;
  });

  it("GET /leads listeler; başkası göremez; admin görür", async () => {
    const mine = await call<LeadDto[]>("rep1", "GET", "/api/pipeline/leads");
    expect(mine.body.map((l) => l.id)).toContain(id);
    const theirs = await call<LeadDto[]>("rep2", "GET", "/api/pipeline/leads");
    expect(theirs.body.map((l) => l.id)).not.toContain(id);
    expect((await call<LeadDto[]>("admin", "GET", "/api/pipeline/leads?q=kaya")).body.map((l) => l.id)).toEqual([id]);
    expect((await call<ApiErrorDto>("rep2", "GET", `/api/pipeline/leads/${id}`)).status).toBe(404);
    expect((await call("viewer", "GET", `/api/pipeline/leads/${id}`)).status).toBe(200);
  });

  it("POST /stage: geçersiz kod 422, tutar eksik 422, başkası 403, ileri geçiş 200", async () => {
    expect(
      (await call<ApiErrorDto>("rep1", "POST", `/api/pipeline/leads/${id}/stage`, { target: "won" })).body.code,
    ).toBe("stage.unknown");
    const noValue = await call<ApiErrorDto>("rep1", "POST", `/api/pipeline/leads/${id}/stage`, { target: "WON" });
    expect(noValue.status).toBe(422);
    expect(noValue.body.code).toBe("stage.value_required");
    expect((await call("rep2", "POST", `/api/pipeline/leads/${id}/stage`, { target: "CONTACTED" })).status).toBe(403);
    const ok = await call<{ lead: LeadDto; events: unknown[] }>("rep1", "POST", `/api/pipeline/leads/${id}/stage`, {
      target: "PROPOSAL",
      contact: { type: "call" },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.lead.currentStage).toBe("PROPOSAL");
    expect(ok.body.events).toHaveLength(3);
  });

  it("GET /leads/:id detay: olaylar, izinli geçişler, geri al açık", async () => {
    const d = await call<LeadDetailDto>("rep1", "GET", `/api/pipeline/leads/${id}`);
    expect(d.status).toBe(200);
    expect(d.body.events.map((e) => e.stageCode)).toEqual(["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL"]);
    expect(d.body.allowedTransitions).toEqual(["WON", "LOST"]);
    expect(d.body.undo.available).toBe(true);
  });

  it("POST /undo geri alır; ikinci geri al 422", async () => {
    const u = await call<{ revertedTo: string }>("rep1", "POST", `/api/pipeline/leads/${id}/undo`);
    expect(u.status).toBe(200);
    expect(u.body.revertedTo).toBe("NEW");
    expect((await call<ApiErrorDto>("rep1", "POST", `/api/pipeline/leads/${id}/undo`)).body.code).toBe("undo.nothing");
  });

  it("WON tutarla, sonra terminal: izinli geçiş yok, LOST 422", async () => {
    const won = await call<{ lead: LeadDto }>("rep1", "POST", `/api/pipeline/leads/${id}/stage`, {
      target: "WON",
      contact: { type: "meeting" },
      value: { amount: 95000, currency: "EUR" },
    });
    expect(won.status).toBe(200);
    expect(won.body.lead.currentStage).toBe("WON");
    const d = await call<LeadDetailDto>("rep1", "GET", `/api/pipeline/leads/${id}`);
    expect(d.body.allowedTransitions).toEqual([]);
    expect(d.body.events.at(-1)?.value).toEqual({ amount: 95000, currency: "EUR" });
    expect(
      (
        await call<ApiErrorDto>("rep1", "POST", `/api/pipeline/leads/${id}/stage`, {
          target: "LOST",
          lostReasonCode: "competitor",
        })
      ).body.code,
    ).toBe("stage.terminal");
  });

  it("POST /stage geriye: satışçı 422, yönetici kapanmış lead'i önceki aşamaya çeker", async () => {
    const rep = await call<ApiErrorDto>("rep1", "POST", `/api/pipeline/leads/${id}/stage`, { target: "CONTACTED" });
    expect(rep.body.code).toBe("stage.terminal");
    const before = await call<LeadDetailDto>("admin", "GET", `/api/pipeline/leads/${id}`);
    expect(before.body.rollbackTargets).toEqual(["CONTACTED", "QUALIFIED", "PROPOSAL"]);
    // İletişim kaydı olan lead Yeni lead'e dönmez (2026-12-03).
    const toNew = await call<ApiErrorDto>("admin", "POST", `/api/pipeline/leads/${id}/stage`, { target: "NEW" });
    expect([toNew.status, toNew.body.code]).toEqual([422, "stage.contacted_not_new"]);
    const back = await call<{ lead: LeadDto; rolledBack: boolean }>(
      "admin",
      "POST",
      `/api/pipeline/leads/${id}/stage`,
      {
        target: "CONTACTED",
      },
    );
    expect(back.status).toBe(200);
    expect(back.body.rolledBack).toBe(true);
    expect(back.body.lead.currentStage).toBe("CONTACTED");
    const d = await call<LeadDetailDto>("rep1", "GET", `/api/pipeline/leads/${id}`);
    expect(d.body.allowedTransitions).toEqual(["QUALIFIED", "PROPOSAL", "WON", "LOST"]);
    expect(d.body.rollbackTargets).toEqual([]);
  });

  it("POST /assign: satışçı havuzdan üstlenir, admin devreder; bilinmeyen lead 404", async () => {
    const pool = await call<{ lead: LeadDto }>("admin", "POST", "/api/pipeline/leads", {
      fullName: "Havuz",
      email: "havuz@x.co",
      assignedUserId: null,
    });
    expect(pool.body.lead.assignedUserId).toBeNull();
    const taken = await call<LeadDto>("rep2", "POST", `/api/pipeline/leads/${pool.body.lead.id}/assign`, {
      toUserId: "rep-2",
    });
    expect(taken.status).toBe(200);
    expect(taken.body.assignedUserId).toBe("rep-2");
    expect(
      (
        await call<ApiErrorDto>("rep2", "POST", `/api/pipeline/leads/${pool.body.lead.id}/assign`, {
          toUserId: "rep-1",
        })
      ).status,
    ).toBe(403);
    expect(
      (await call<LeadDto>("admin", "POST", `/api/pipeline/leads/${pool.body.lead.id}/assign`, { toUserId: "rep-1" }))
        .body.assignedUserId,
    ).toBe("rep-1");
    expect(
      (
        await call("admin", "POST", "/api/pipeline/leads/00000000-0000-4000-8000-000000000000/assign", {
          toUserId: null,
        })
      ).status,
    ).toBe(404);
  });
});

describe("bildirimler", () => {
  it("admin satışçıya lead atar → satışçıda okunmamış bildirim; yalnız sahibi okundu yapar; tümünü okundu", async () => {
    const created = await call<{ lead: LeadDto }>("admin", "POST", "/api/pipeline/leads", {
      fullName: "Bildirim Test",
      email: "bildirim@example.com",
      country: "TR",
      assignedUserId: "rep-2",
    });
    expect(created.status).toBe(201);
    const mine = await call<NotificationsDto>("rep2", "GET", "/api/pipeline/notifications");
    expect(mine.status).toBe(200);
    expect(mine.body.unreadCount).toBeGreaterThanOrEqual(1);
    const n = mine.body.items.find((x) => x.leadId === created.body.lead.id)!;
    expect(n).toMatchObject({
      type: "lead_assigned",
      readAt: null,
      body: { leadName: "Bildirim Test", country: "TR" },
    });
    // Başkasının bildirimi görünmez (rep1'in kendi bildirimleri olabilir: önceki testlerde ona lead atandı).
    const others = await call<NotificationsDto>("rep1", "GET", "/api/pipeline/notifications");
    expect(others.body.items.some((x) => x.leadId === created.body.lead.id)).toBe(false);
    expect((await call("rep1", "POST", `/api/pipeline/notifications/${n.id}/read`)).status).toBe(404);
    expect((await call("rep2", "POST", `/api/pipeline/notifications/${n.id}/read`)).status).toBe(200);
    const after = await call<NotificationsDto>("rep2", "GET", "/api/pipeline/notifications");
    expect(after.body.items.find((x) => x.id === n.id)?.readAt).not.toBeNull();
    expect((await call<{ marked: number }>("rep2", "POST", "/api/pipeline/notifications/read-all")).body.marked).toBe(
      after.body.unreadCount,
    );
    expect((await call(null, "GET", "/api/pipeline/notifications")).status).toBe(401);
  });
});

describe("aktiviteler (Faz 6a)", () => {
  let leadId: string;
  let activityId: string;

  it("yeni lead zincirde (takipsiz değil); aktivite eklenince zincir yerine iş; görüntüleyici ve başkası ekleyemez; tür/tarih/not doğrulanır", async () => {
    const created = await call<{ lead: LeadDto }>("rep1", "POST", "/api/pipeline/leads", {
      fullName: "Aktivite Testi",
      email: "aktivite@example.com",
      country: "tr",
    });
    leadId = created.body.lead.id;
    const before = (await call<LeadListDto[]>("rep1", "GET", "/api/pipeline/leads")).body.find((l) => l.id === leadId);
    // 2026-12-07: dönüş zincirinin sonraki adımı (açılıştan 2 saat) sonraki adımdır; lead takipsiz sayılmaz.
    expect(before).toMatchObject({ openActivities: 0, nextActivity: null, rotting: false });
    expect(before?.followUp).toMatchObject({ source: "no_reply", hours: 2 });

    expect((await call("viewer", "POST", `/api/pipeline/leads/${leadId}/activities`, { type: "call" })).status).toBe(
      403,
    );
    expect(
      (await call("rep2", "POST", `/api/pipeline/leads/${leadId}/activities`, { type: "call", dueAt: "2030-01-01" }))
        .status,
    ).toBe(403);
    const badType = await call<ApiErrorDto>("rep1", "POST", `/api/pipeline/leads/${leadId}/activities`, {
      type: "fax",
      dueAt: "2030-01-01T09:00:00Z",
    });
    expect(badType.status).toBe(422);
    expect(badType.body.code).toBe("activity.type_unknown");
    const noDate = await call<ApiErrorDto>("rep1", "POST", `/api/pipeline/leads/${leadId}/activities`, {
      type: "call",
      dueAt: "dün",
    });
    expect(noDate.body.code).toBe("activity.due_required");
    // Zincir tarihinin yerine geçen iş not ister.
    const noNote = await call<ApiErrorDto>("rep1", "POST", `/api/pipeline/leads/${leadId}/activities`, {
      type: "call",
      dueAt: "2030-01-01T09:00:00Z",
      notes: "  ",
      replacesFollowUp: true,
    });
    expect(noNote.status).toBe(422);
    expect(noNote.body.code).toBe("activity.note_required");

    const ok = await call<ActivityDto>("rep1", "POST", `/api/pipeline/leads/${leadId}/activities`, {
      type: "meeting",
      subject: "Keşif toplantısı",
      dueAt: "2030-01-01T09:00:00Z",
      notes: "Saha ölçüsü",
    });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({
      leadId,
      type: "meeting",
      subject: "Keşif toplantısı",
      dueAt: "2030-01-01T09:00:00.000Z",
      doneAt: null,
      autoCreated: false,
      createdByUserId: "rep-1",
    });
    activityId = ok.body.id;
    const after = (await call<LeadListDto[]>("rep1", "GET", "/api/pipeline/leads")).body.find((l) => l.id === leadId);
    expect(after).toMatchObject({ openActivities: 1, rotting: false, followUp: null });
    expect(after?.nextActivity?.id).toBe(activityId);
  });

  it("Teklif gönderildi takip işi açmaz (2026-12-01); detayda aktiviteler; Bugün listesinde yaklaşan", async () => {
    const moved = await call<Record<string, unknown>>("rep1", "POST", `/api/pipeline/leads/${leadId}/stage`, {
      target: "PROPOSAL",
      contact: { type: "email" },
    });
    expect(moved.status).toBe(200);
    expect(moved.body["followUp"]).toBeUndefined();
    const detail = await call<LeadDetailDto>("rep1", "GET", `/api/pipeline/leads/${leadId}`);
    // Elle planlanan iş + aşama penceresinde girilen temas (aşama kapısı).
    expect(detail.body.activities).toHaveLength(2);
    expect(detail.body.lead.contact).toMatchObject({ state: "contacted", count: 1, lastType: "email" });
    expect(detail.body.lead.openActivities).toBe(1);

    const today = await call<TodayDto>("rep1", "GET", "/api/pipeline/activities/today");
    expect(today.status).toBe(200);
    const ids = today.body.upcoming.map((x) => x.activity.id);
    expect(ids).toEqual([activityId]);
    expect(today.body.upcoming.find((x) => x.activity.id === activityId)?.lead).toMatchObject({
      id: leadId,
      fullName: "Aktivite Testi",
      currentStage: "PROPOSAL",
    });
    expect((await call<TodayDto>("rep2", "GET", "/api/pipeline/activities/today")).body.upcoming).toEqual([]);
  });

  it("tamamla, yeniden aç, sil; bilinmeyen 404", async () => {
    const done = await call<ActivityDto>("rep1", "POST", `/api/pipeline/activities/${activityId}/done`, { done: true });
    expect(done.status).toBe(200);
    expect(typeof done.body.doneAt).toBe("string");
    // Faz 7g (§4.1): tamamlanmışı satışçı yeniden açamaz ve silemez; yönetici açar.
    expect((await call("rep1", "POST", `/api/pipeline/activities/${activityId}/done`, { done: false })).status).toBe(
      403,
    );
    expect((await call("rep1", "DELETE", `/api/pipeline/activities/${activityId}`)).status).toBe(403);
    const reopen = await call<ActivityDto>("admin", "POST", `/api/pipeline/activities/${activityId}/done`, {
      done: false,
    });
    expect(reopen.body.doneAt).toBeNull();
    expect((await call("rep2", "DELETE", `/api/pipeline/activities/${activityId}`)).status).toBe(403);
    expect((await call("rep1", "DELETE", `/api/pipeline/activities/${activityId}`)).status).toBe(204);
    expect((await call("rep1", "DELETE", `/api/pipeline/activities/${activityId}`)).status).toBe(404);
  });
});

describe("fırsat alanları ve pano (Faz 6b)", () => {
  let leadId: string;

  it("PATCH /leads/:id: alanlar güncellenir; görüntüleyici 403, başkası 403, geçersiz 422; detay ve liste yeni alanları taşır", async () => {
    // Faz 7g: fırsat alanlarıyla lead'i yönetici açar (satışçı açarken veremez).
    const created = await call<{ lead: LeadDto }>("admin", "POST", "/api/pipeline/leads", {
      fullName: "Fırsat Testi",
      email: "firsat@example.com",
      country: "tr",
      assignedUserId: "rep-1",
      courtCount: "3",
      courtModel: "Panoramic",
    });
    expect(created.status).toBe(201);
    expect(created.body.lead).toMatchObject({ courtCount: 3, courtModel: "Panoramic", expectedCloseDate: null });
    leadId = created.body.lead.id;

    // Satışçı yalnız not yazar (Faz 7e); diğer alanlar 403 admin_only.
    const repNote = await call<LeadDto>("rep1", "PATCH", `/api/pipeline/leads/${leadId}`, { notes: "fuar" });
    expect(repNote.status).toBe(200);
    const repFields = await call<ApiErrorDto>("rep1", "PATCH", `/api/pipeline/leads/${leadId}`, { courtCount: 4 });
    expect(repFields.status).toBe(403);
    expect(repFields.body.code).toBe("admin_only");
    const ok = await call<LeadDto>("admin", "PATCH", `/api/pipeline/leads/${leadId}`, {
      courtCount: 4,
      expectedCloseDate: "2026-12-15",
      notes: "fuar",
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({
      courtCount: 4,
      courtModel: "Panoramic",
      expectedCloseDate: "2026-12-15",
      notes: "fuar",
    });

    expect((await call("viewer", "PATCH", `/api/pipeline/leads/${leadId}`, { notes: "X" })).status).toBe(403);
    expect((await call("rep2", "PATCH", `/api/pipeline/leads/${leadId}`, { notes: "X" })).status).toBe(403);
    const bad = await call<ApiErrorDto>("admin", "PATCH", `/api/pipeline/leads/${leadId}`, {
      expectedCloseDate: "yarın",
    });
    expect(bad.status).toBe(422);
    expect(bad.body.code).toBe("lead.expected_close_invalid");
    expect(
      (await call("admin", "PATCH", "/api/pipeline/leads/00000000-0000-4000-8000-000000000000", { city: "X" })).status,
    ).toBe(404);

    // Müşteriye özel çalışma para birimi (2026-11-20): yönetici girer, satışçı giremez, boş değer temizler.
    const repCur = await call<ApiErrorDto>("rep1", "PATCH", `/api/pipeline/leads/${leadId}`, { currency: "USD" });
    expect(repCur.status).toBe(403);
    const cur = await call<LeadDto>("admin", "PATCH", `/api/pipeline/leads/${leadId}`, { currency: "usd" });
    expect(cur.body.currency).toBe("USD");
    const curBad = await call<ApiErrorDto>("admin", "PATCH", `/api/pipeline/leads/${leadId}`, { currency: "dolar" });
    expect(curBad.body.code).toBe("lead.currency_invalid");

    const detail = await call<LeadDetailDto>("rep1", "GET", `/api/pipeline/leads/${leadId}`);
    expect(detail.body.lead).toMatchObject({
      courtCount: 4,
      expectedCloseDate: "2026-12-15",
      value: null,
      currency: "USD",
    });
    expect(
      (await call<LeadDto>("admin", "PATCH", `/api/pipeline/leads/${leadId}`, { currency: "" })).body.currency,
    ).toBe(null);
    expect(typeof detail.body.lead.stageEnteredAt).toBe("string");
  });

  it("GET /board: filtreler ve kolon istatistikleri; reference kurları verir", async () => {
    const ref = await call<ReferenceDto>("rep1", "GET", "/api/pipeline/reference");
    expect(ref.body.eurRates).toMatchObject({ EUR: 1, USD: 0.92 });

    await call("rep1", "POST", `/api/pipeline/leads/${leadId}/stage`, {
      target: "CONTACTED",
      contact: { type: "call" },
    });
    await call("rep1", "POST", `/api/pipeline/leads/${leadId}/stage`, {
      target: "PROPOSAL",
      qualificationAnswers: { budget_approved: true, site_known: true, install_within_12m: true },
      value: { amount: 50_000, currency: "EUR" },
    });
    // Teklif takibi artık otomatik açılmaz (2026-12-01): takipli görünmesi için elle plan.
    await call("rep1", "POST", `/api/pipeline/leads/${leadId}/activities`, {
      type: "call",
      dueAt: "2030-01-01T09:00:00Z",
    });
    const board = await call<BoardDto>("rep1", "GET", "/api/pipeline/board?owner=me&country=tr");
    expect(board.status).toBe(200);
    const me = board.body.leads.find((l) => l.id === leadId);
    expect(me).toMatchObject({ currentStage: "PROPOSAL", value: { amount: 50_000, currency: "EUR" }, rotting: false });
    expect(board.body.columns.map((c) => c.stage)).toEqual([
      "NEW",
      "CONTACTED",
      "QUALIFIED",
      "PROPOSAL",
      "WON",
      "LOST",
    ]);
    const proposal = board.body.columns.find((c) => c.stage === "PROPOSAL")!;
    expect(proposal.count).toBeGreaterThanOrEqual(1);
    expect(proposal.totalEur).toBeGreaterThanOrEqual(50_000);

    const pool = await call<BoardDto>("admin", "GET", "/api/pipeline/board?owner=pool");
    expect(pool.body.leads.every((l) => l.assignedUserId === null)).toBe(true);
    const bySource = await call<BoardDto>("admin", "GET", "/api/pipeline/board?source=manual");
    expect(bySource.body.leads.length).toBeGreaterThan(0);
    expect(bySource.body.leads.every((l) => l.source === "manual")).toBe(true);
    expect((await call<BoardDto>("admin", "GET", "/api/pipeline/board?source=import")).body.leads).toEqual([]);
    const rotting = await call<BoardDto>("admin", "GET", "/api/pipeline/board?rotting=1");
    expect(rotting.body.leads.every((l) => l.rotting)).toBe(true);
    expect(rotting.body.leads.some((l) => l.id === leadId)).toBe(false);
    // Geçersiz ülke parametresi yok sayılır; görüntüleyici okuyabilir.
    expect((await call<BoardDto>("viewer", "GET", "/api/pipeline/board?country=xyz")).status).toBe(200);
    expect((await call("rep1", "GET", "/api/pipeline/board")).status).toBe(200);
    expect((await call(null, "GET", "/api/pipeline/board")).status).toBe(401);
  });
});

describe("raporlar (Faz 6c)", () => {
  it("GET /reports: ay parametresi, boş/dolu veride şekil sabit; görüntüleyici okur; oturumsuz 401", async () => {
    const r = await call<ReportDto>("admin", "GET", "/api/pipeline/reports?months=6");
    expect(r.status).toBe(200);
    expect(r.body.months).toHaveLength(6);
    expect(r.body.wonByMonth).toHaveLength(6);
    expect(r.body.conversionByStage.map((c) => c.stage)).toEqual(["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL"]);
    expect(typeof r.body.kpis.openCount).toBe("number");
    expect(Array.isArray(r.body.openByCountry)).toBe(true);
    expect(Array.isArray(r.body.lostReasons)).toBe(true);
    expect(Array.isArray(r.body.leadsBySource)).toBe(true);
    // Önceki testlerde en az bir lead Teklif'e taşındı: kaynağa göre satır var, açık hat sayısı ≥ 1.
    expect(r.body.leadsBySource.length).toBeGreaterThan(0);
    expect(r.body.kpis.openCount).toBeGreaterThan(0);
    expect((await call<ReportDto>("viewer", "GET", "/api/pipeline/reports")).body.months).toHaveLength(12);
    expect((await call<ReportDto>("rep1", "GET", "/api/pipeline/reports?months=abc")).body.months).toHaveLength(12);
    expect((await call(null, "GET", "/api/pipeline/reports")).status).toBe(401);
  });

  it("POST /stage LOST: açıklama zorunlu (A4); açıklamayla kaydedilir ve olayda döner", async () => {
    const created = await call<{ lead: LeadDto }>("rep1", "POST", "/api/pipeline/leads", {
      fullName: "Kayıp Deneme",
      email: "kayip-deneme@example.com",
      country: "TR",
    });
    const leadId = created.body.lead.id;
    const noNote = await call<ApiErrorDto>("rep1", "POST", `/api/pipeline/leads/${leadId}/stage`, {
      target: "LOST",
      lostReasonCode: "no_response",
    });
    expect(noNote.body.code).toBe("stage.note_required");
    const ok = await call("rep1", "POST", `/api/pipeline/leads/${leadId}/stage`, {
      target: "LOST",
      lostReasonCode: "no_response",
      lostNote: "Üç kez arandı, açmadı.",
    });
    expect(ok.status).toBe(200);
    const d = await call<LeadDetailDto>("rep1", "GET", `/api/pipeline/leads/${leadId}`);
    expect(d.body.events.at(-1)).toMatchObject({ stageCode: "LOST", lostNote: "Üç kez arandı, açmadı." });
  });

  it("yönetici muaf (2026-12-11): temassız İletişim kuruldu, notsuz Kaybedildi ve notsuz takip değişimi; neden yine zorunlu", async () => {
    const created = await call<{ lead: LeadDto }>("admin", "POST", "/api/pipeline/leads", {
      fullName: "Yönetici Muaf",
      email: "yonetici-muaf@example.com",
      country: "TR",
    });
    const leadId = created.body.lead.id;
    const noteless = await call<ActivityDto>("admin", "POST", `/api/pipeline/leads/${leadId}/activities`, {
      type: "call",
      dueAt: "2030-01-01T09:00:00Z",
      notes: "",
      replacesFollowUp: true,
    });
    expect(noteless.status).toBe(201);
    const contacted = await call("admin", "POST", `/api/pipeline/leads/${leadId}/stage`, { target: "CONTACTED" });
    expect(contacted.status).toBe(200);
    const noReason = await call<ApiErrorDto>("admin", "POST", `/api/pipeline/leads/${leadId}/stage`, {
      target: "LOST",
    });
    expect(noReason.body.code).toBe("stage.reason_required");
    const lost = await call("admin", "POST", `/api/pipeline/leads/${leadId}/stage`, {
      target: "LOST",
      lostReasonCode: "no_response",
    });
    expect(lost.status).toBe(200);
  });

  it("GET /reports/lost-check (A4): yönetici ve görüntüleyici okur, satışçıya 422, oturumsuz 401", async () => {
    const r = await call<LostCheckReportDto>("admin", "GET", "/api/pipeline/reports/lost-check");
    expect(r.status).toBe(200);
    expect(Object.keys(r.body.counts).sort()).toEqual([
      "no_contact",
      "no_response_but_replied",
      "price_without_proposal",
      "unqualified_after_qualified",
    ]);
    // Önceki testte temassız lead "Yanıt vermiyor" ile kaybedildi.
    expect(r.body.rows.some((x) => x.fullName === "Kayıp Deneme" && x.rules.includes("no_contact"))).toBe(true);
    expect((await call("viewer", "GET", "/api/pipeline/reports/lost-check")).status).toBe(200);
    expect((await call<ApiErrorDto>("rep1", "GET", "/api/pipeline/reports/lost-check")).body.code).toBe(
      "report.forbidden",
    );
    expect((await call(null, "GET", "/api/pipeline/reports/lost-check")).status).toBe(401);
  });

  it("GET /reports/response (A5): şekil; satışçı yalnız kendi satırı; bozuk tarih 422", async () => {
    const r = await call<ResponseReportDto>("admin", "GET", "/api/pipeline/reports/response?source=manual");
    expect(r.status).toBe(200);
    expect(r.body.scope).toMatchObject({ source: "manual", repScoped: false });
    expect(typeof r.body.total.leads).toBe("number");
    const rep = await call<ResponseReportDto>("rep1", "GET", "/api/pipeline/reports/response");
    expect(rep.body.scope.repScoped).toBe(true);
    expect(rep.body.rows.every((x) => x.ownerId === "rep-1")).toBe(true);
    expect((await call<ApiErrorDto>("admin", "GET", "/api/pipeline/reports/response?from=x")).body.code).toBe(
      "report.range",
    );
    expect((await call(null, "GET", "/api/pipeline/reports/response")).status).toBe(401);
  });

  it("GET /reports/team: yönetici ve görüntüleyici okur, satışçıya 422; şekil ve toplamlar tutarlı", async () => {
    const r = await call<TeamReportDto>("admin", "GET", "/api/pipeline/reports/team");
    expect(r.status).toBe(200);
    expect(r.body.scope).toEqual({ from: null, to: null });
    expect(r.body.leadFlow).toHaveLength(12);
    expect(r.body.leadFlow.at(-1)).toMatchObject({ week: r.body.week.key, current: true });
    expect(r.body.thresholds).toEqual({ deviation: 0.25, neverReached: 5, overdue: 5 });
    // Önceki testler lead açtı: en az bir sahip satırı var; satırlar + havuz = toplam.
    expect(r.body.rows.length).toBeGreaterThan(0);
    const sum = (k: "received" | "open") => r.body.rows.reduce((s, x) => s + x[k], 0) + r.body.pool[k];
    expect(sum("received")).toBe(r.body.total.received);
    expect(sum("open")).toBe(r.body.total.open);
    expect(r.body.kpis.received).toBe(r.body.total.received);
    expect(r.body.kpis.assigned).toBe(r.body.total.received - r.body.pool.received);
    // Dönem süzgeci: gelecekteki bir aralıkta gelen lead yok, açık yük aynı kalır.
    const future = await call<TeamReportDto>("viewer", "GET", "/api/pipeline/reports/team?from=2099-01-01");
    expect(future.status).toBe(200);
    expect([future.body.total.received, future.body.total.open]).toEqual([0, r.body.total.open]);
    // Gelen lead tabloları: dönemden bağımsız, satırlar + havuz = toplam; silinen lead sayılmaz.
    const d30 = (b: TeamReportDto) => b.intake.total.d30;
    expect(d30(r.body)).toBeGreaterThan(0);
    expect(d30(future.body)).toBe(d30(r.body));
    expect(r.body.intake.rows.reduce((s, x) => s + x.d30, 0) + r.body.intake.pool.d30).toBe(d30(r.body));
    const extra = await call<{ lead: LeadDto }>("admin", "POST", "/api/pipeline/leads", {
      fullName: "Silinecek Lead",
      email: "silinecek-intake@x.co",
      assignedUserId: "rep-2",
    });
    const added = await call<TeamReportDto>("admin", "GET", "/api/pipeline/reports/team");
    expect([d30(added.body), added.body.intake.total.h24]).toEqual([d30(r.body) + 1, r.body.intake.total.h24 + 1]);
    const del = await call("admin", "DELETE", `/api/pipeline/leads/${extra.body.lead.id}`, { reason: "deneme" });
    expect(del.status).toBeLessThan(300);
    expect(d30((await call<TeamReportDto>("admin", "GET", "/api/pipeline/reports/team")).body)).toBe(d30(r.body));
    expect((await call<ApiErrorDto>("rep1", "GET", "/api/pipeline/reports/team")).body.code).toBe("report.forbidden");
    expect((await call<ApiErrorDto>("admin", "GET", "/api/pipeline/reports/team?from=x")).body.code).toBe(
      "report.range",
    );
    expect((await call(null, "GET", "/api/pipeline/reports/team")).status).toBe(401);
  });
});

describe("kuruluşlar ve kişiler (Faz 6d)", () => {
  let orgId: string;
  let leadId: string;

  it("POST/PATCH /organizations yalnız admin (Faz 7e); görüntüleyici ve satışçı 403; aynı ad 422; GET listesi özetlerle", async () => {
    const repTry = await call<ApiErrorDto>("rep1", "POST", "/api/pipeline/organizations", { name: "Kulüp API" });
    expect(repTry.status).toBe(403);
    expect(repTry.body.code).toBe("admin_only");
    const created = await call<OrganizationDto>("admin", "POST", "/api/pipeline/organizations", {
      name: "Kulüp API",
      country: "tr",
      type: "club",
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: "Kulüp API", country: "TR", type: "club" });
    orgId = created.body.id;
    expect((await call("viewer", "POST", "/api/pipeline/organizations", { name: "X" })).status).toBe(403);
    const dup = await call<ApiErrorDto>("admin", "POST", "/api/pipeline/organizations", {
      name: "kulüp api",
      country: "TR",
    });
    expect(dup.status).toBe(422);
    expect(dup.body.code).toBe("organization.duplicate");
    const noName = await call<ApiErrorDto>("admin", "POST", "/api/pipeline/organizations", {});
    expect(noName.status).toBe(422);
    expect((await call("rep1", "PATCH", `/api/pipeline/organizations/${orgId}`, { website: "k.example" })).status).toBe(
      403,
    );
    const upd = await call<OrganizationDto>("admin", "PATCH", `/api/pipeline/organizations/${orgId}`, {
      website: "k.example",
    });
    expect(upd.body.website).toBe("k.example");
    expect(
      (await call("admin", "PATCH", "/api/pipeline/organizations/00000000-0000-4000-8000-000000000000", { name: "Y" }))
        .status,
    ).toBe(404);

    const lead = await call<{ lead: LeadDto }>("admin", "POST", "/api/pipeline/leads", {
      fullName: "Kuruluş Testi",
      email: "kurulus@example.com",
      country: "tr",
      assignedUserId: "rep-1",
      organizationId: orgId,
    });
    leadId = lead.body.lead.id;
    expect(lead.body.lead.organizationId).toBe(orgId);
    const list = await call<OrganizationSummaryDto[]>("rep1", "GET", "/api/pipeline/organizations?q=api");
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ organization: { id: orgId }, leadCount: 1, openCount: 1, wonCount: 0 });
    const detail = await call<LeadDetailDto>("rep1", "GET", `/api/pipeline/leads/${leadId}`);
    expect(detail.body.organization?.id).toBe(orgId);
  });

  it("PATCH /leads/:id/contact yalnız admin (Faz 7e); GET /persons; GET /search", async () => {
    const repTry = await call<ApiErrorDto>("rep1", "PATCH", `/api/pipeline/leads/${leadId}/contact`, { fullName: "X" });
    expect(repTry.status).toBe(403);
    expect(repTry.body.code).toBe("admin_only");
    const ok = await call<LeadDto>("admin", "PATCH", `/api/pipeline/leads/${leadId}/contact`, {
      fullName: "Kuruluş Testi 2",
      phone: "+90 532 111 22 33",
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({
      fullName: "Kuruluş Testi 2",
      phoneE164: "+905321112233",
      email: "kurulus@example.com",
    });
    const bad = await call<ApiErrorDto>("admin", "PATCH", `/api/pipeline/leads/${leadId}/contact`, {
      email: "",
      phone: "",
    });
    expect(bad.status).toBe(422);
    expect(bad.body.code).toBe("lead.contact_required");
    expect((await call("viewer", "PATCH", `/api/pipeline/leads/${leadId}/contact`, { fullName: "X" })).status).toBe(
      403,
    );

    const persons = await call<PersonSummaryDto[]>("rep1", "GET", "/api/pipeline/persons?q=kurulus@");
    expect(persons.body).toHaveLength(1);
    expect(persons.body[0]).toMatchObject({ person: { fullName: "Kuruluş Testi 2", phoneE164: "+905321112233" } });
    expect(persons.body[0]?.leads.map((l) => l.id)).toEqual([leadId]);
    const byOrg = await call<PersonSummaryDto[]>("admin", "GET", `/api/pipeline/persons?organizationId=${orgId}`);
    expect(Array.isArray(byOrg.body)).toBe(true);

    const search = await call<SearchDto>("rep1", "GET", "/api/pipeline/search?q=kurulu%C5%9F");
    expect(search.status).toBe(200);
    expect(search.body.leads.some((l) => l.id === leadId)).toBe(true);
    expect(search.body.organizations.some((o) => o.id === orgId)).toBe(false); // "Kulüp API" aramayla eşleşmez
    expect(search.body.persons.length).toBeGreaterThan(0);
    expect((await call<SearchDto>("rep1", "GET", "/api/pipeline/search?q=k")).body).toEqual({
      leads: [],
      persons: [],
      organizations: [],
    });
    expect((await call(null, "GET", "/api/pipeline/search?q=ab")).status).toBe(401);
  });
});

describe("actorFromSession", () => {
  it("userId yoksa e-posta; rol eşlemesi", () => {
    expect(actorFromSession(undefined)).toBeUndefined();
    expect(actorFromSession({ role: "rep" })).toBeUndefined();
    expect(actorFromSession({ email: "a@b.co", role: "admin" })).toEqual({
      userId: "a@b.co",
      isAdmin: true,
      readOnly: false,
      seesCampaign: false,
      seesLogs: false,
    });
    expect(actorFromSession({ userId: "7", email: "a@b.co", role: "viewer" })).toEqual({
      userId: "7",
      isAdmin: true,
      readOnly: true,
      seesCampaign: false,
      seesLogs: false,
    });
  });
});

describe("Nitelikli ayrıntıları", () => {
  const YES = { budget_approved: true, site_known: true, install_within_12m: true };

  it("POST /stage QUALIFIED (Üzerinde çalışılıyor): ayrıntılar isteğe bağlı; verilirse üçü birlikte, kaydedilir", async () => {
    const created = await call<{ lead: LeadDto }>("rep1", "POST", "/api/pipeline/leads", {
      fullName: "Nitelik Deneme",
      email: "nitelik@example.com",
    });
    const path = `/api/pipeline/leads/${created.body.lead.id}/stage`;

    // 2026-12-01 (ADR-0017): üç soru ve ayrıntılar zorunlu değil; temas kaydı yoksa aşama kapısı yine sorar.
    const none = await call<ApiErrorDto>("rep1", "POST", path, { target: "QUALIFIED" });
    expect([none.status, none.body.code]).toEqual([422, "stage.contact_required"]);

    const partial = await call<ApiErrorDto>("rep1", "POST", path, {
      target: "QUALIFIED",
      contact: { type: "call" },
      qualificationAnswers: YES,
      qualificationDetails: { budgetAmount: 120000, budgetCurrency: "EUR", site: "", installMonths: null },
    });
    expect(partial.body.details?.["missing"]).toEqual(["site", "install"]);

    const ok = await call<{ lead: LeadDto }>("rep1", "POST", path, {
      target: "QUALIFIED",
      contact: { type: "call" },
      qualificationAnswers: YES,
      qualificationDetails: {
        budgetAmount: 120000,
        budgetCurrency: "EUR",
        site: "Antalya, Lara",
        installMonths: null,
        installMonth: "2027-04",
      },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.lead.currentStage).toBe("QUALIFIED");

    const detail = await call<LeadDetailDto>("rep1", "GET", `/api/pipeline/leads/${created.body.lead.id}`);
    const byStage = Object.fromEntries(detail.body.events.map((e) => [e.stageCode, e.qualificationDetails ?? null]));
    expect(byStage).toEqual({
      NEW: null,
      CONTACTED: null,
      QUALIFIED: {
        budgetAmount: 120000,
        budgetCurrency: "EUR",
        site: "Antalya, Lara",
        installMonths: null,
        installMonth: "2027-04",
      },
    });

    // Ayrıntısız ve sorusuz da geçer (yalnız temas).
    const plain = await call<{ lead: LeadDto }>("rep1", "POST", "/api/pipeline/leads", {
      fullName: "Sade Potansiyel",
      email: "sade@example.com",
    });
    const moved = await call<{ lead: LeadDto }>("rep1", "POST", `/api/pipeline/leads/${plain.body.lead.id}/stage`, {
      target: "QUALIFIED",
      contact: { type: "whatsapp" },
    });
    expect([moved.status, moved.body.lead.currentStage]).toEqual([200, "QUALIFIED"]);
  });
});

describe("mükerrer elle lead (2026-12-01)", () => {
  it("açık lead varsa 409 lead.duplicate (lead kimliği, açabilir mi); kapanmışsa onayla açılır", async () => {
    const body = { fullName: "Tekrar Kişi", email: "tekrar@example.com", phone: "+44 7700 900123", country: "GB" };
    const first = await call<{ lead: LeadDto }>("rep1", "POST", "/api/pipeline/leads", body);
    expect(first.status).toBe(201);
    const leadId = first.body.lead.id;

    // Başka satışçı aynı telefonla: lead onun değil, açamaz.
    const other = await call<ApiErrorDto>("rep2", "POST", "/api/pipeline/leads", {
      fullName: "Tekrar",
      phone: "07700 900123",
      country: "GB",
    });
    expect(other.status).toBe(409);
    expect(other.body.code).toBe("lead.duplicate");
    expect(other.body.details).toMatchObject({ leadId, stage: "NEW", assignedUserId: "rep-1", canOpen: false });
    // Açık lead varken onay da yeni lead açmaz.
    const forced = await call<ApiErrorDto>("rep1", "POST", "/api/pipeline/leads", {
      ...body,
      confirmAfterClosed: true,
    });
    expect(forced.status).toBe(409);
    expect(forced.body.details).toMatchObject({ leadId, canOpen: true });

    const lost = await call("admin", "POST", `/api/pipeline/leads/${leadId}/stage`, {
      target: "LOST",
      lostReasonCode: "competitor",
      lostNote: "Rakip firmayla anlaştı.",
    });
    expect(lost.status).toBe(200);
    const closed = await call<ApiErrorDto>("rep2", "POST", "/api/pipeline/leads", { ...body, fullName: "Tekrar" });
    expect(closed.status).toBe(409);
    expect(closed.body.code).toBe("lead.duplicate_closed");
    expect(closed.body.details).toMatchObject({ leadId, stage: "LOST" });

    const again = await call<{ lead: LeadDto }>("rep2", "POST", "/api/pipeline/leads", {
      ...body,
      confirmAfterClosed: true,
    });
    expect(again.status).toBe(201);
    expect(again.body.lead.id).not.toBe(leadId);
  });
});

describe("telefonda sesli uyarı (ntfy, 2026-12-01)", () => {
  it("herkes yalnız kendi kanalını açar ve görür; deneme yalnız kendi kanalına; kapatınca gönderim durur", async () => {
    expect((await call(null, "GET", "/api/pipeline/ntfy")).status).toBe(401);
    const off = await call<NtfyStatusDto>("rep1", "GET", "/api/pipeline/ntfy");
    expect(off.body).toEqual({ enabled: true, active: false, topic: null, subscribeUrl: null, server: "ntfy.sh" });

    const noTest = await call<ApiErrorDto>("rep1", "POST", "/api/pipeline/ntfy/test");
    expect(noTest.body.code).toBe("ntfy.not_active");

    const on = await call<NtfyStatusDto>("rep1", "POST", "/api/pipeline/ntfy", { lang: "tr" });
    expect(on.status).toBe(200);
    expect(on.body.topic).toMatch(/^unx-[a-z0-9]{20}$/);
    expect(on.body.subscribeUrl).toBe(`ntfy://ntfy.sh/${on.body.topic}?display=Unixpadel+CRM`);
    const rep2 = await call<NtfyStatusDto>("rep2", "POST", "/api/pipeline/ntfy", { lang: "en" });
    expect(rep2.body.topic).not.toBe(on.body.topic);
    // Görüntüleyici de kendi kanalını açabilir.
    expect((await call<NtfyStatusDto>("viewer", "GET", "/api/pipeline/ntfy")).body.active).toBe(false);

    ntfySent.sent = [];
    expect((await call("rep1", "POST", "/api/pipeline/ntfy/test")).status).toBe(200);
    expect(ntfySent.sent.map((m) => m.topic)).toEqual([on.body.topic]);

    // Yöneticinin rep-1'e atadığı yeni lead: yalnız rep-1'in kanalına, müşteri bilgisi olmadan.
    ntfySent.sent = [];
    const created = await call<{ lead: LeadDto }>("admin", "POST", "/api/pipeline/leads", {
      fullName: "Ntfy Müşterisi",
      email: "ntfy-musteri@example.com",
      country: "TR",
      assignedUserId: "rep-1",
    });
    expect(created.status).toBe(201);
    expect(ntfySent.sent).toHaveLength(1);
    expect(ntfySent.sent[0]).toMatchObject({ topic: on.body.topic, priority: 5 });
    expect(JSON.stringify(ntfySent.sent[0])).not.toContain("Ntfy Müşterisi");

    const regen = await call<NtfyStatusDto>("rep1", "POST", "/api/pipeline/ntfy/regenerate", { lang: "tr" });
    expect(regen.body.topic).not.toBe(on.body.topic);

    const closed = await call<NtfyStatusDto>("rep1", "DELETE", "/api/pipeline/ntfy");
    expect(closed.body.active).toBe(false);
    ntfySent.sent = [];
    await call("admin", "POST", "/api/pipeline/leads", {
      fullName: "Ntfy İkinci",
      email: "ntfy-ikinci@example.com",
      country: "TR",
      assignedUserId: "rep-1",
    });
    expect(ntfySent.sent).toEqual([]);
  });
});

describe("satışçı tatili (2026-12-10)", () => {
  it("kendi tatilini açar, değiştirir, bitirir; başkasınınkini yalnız yönetici; görüntüleyici yazamaz", async () => {
    expect((await call(null, "GET", "/api/pipeline/vacation/me")).status).toBe(401);
    const off = await call<VacationStatusDto>("rep1", "GET", "/api/pipeline/vacation/me");
    expect(off.body).toMatchObject({ userId: "rep-1", active: false, endsOn: null });

    const past = await call<ApiErrorDto>("rep1", "PUT", "/api/pipeline/vacation/me", { endsOn: "2000-01-01" });
    expect(past.status).toBe(422);
    expect(past.body.code).toBe("vacation.date_past");
    expect((await call<ApiErrorDto>("rep1", "PUT", "/api/pipeline/vacation/me", { endsOn: "dün" })).body.code).toBe(
      "vacation.invalid_date",
    );

    const on = await call<VacationStatusDto>("rep1", "PUT", "/api/pipeline/vacation/me", { endsOn: null });
    expect(on.status).toBe(200);
    expect(on.body).toMatchObject({ userId: "rep-1", active: true, endsOn: null, setBy: "rep-1", released: 0 });

    expect((await call<ApiErrorDto>("rep1", "PUT", "/api/pipeline/vacations/rep-2", { endsOn: null })).status).toBe(
      403,
    );
    expect((await call("viewer", "PUT", "/api/pipeline/vacation/me", { endsOn: null })).status).toBe(403);
    const byAdmin = await call<VacationStatusDto>("admin", "PUT", "/api/pipeline/vacations/rep-2", { endsOn: null });
    expect(byAdmin.body).toMatchObject({ userId: "rep-2", active: true, setBy: "admin" });

    // Herkes "tatilde" etiketini görür.
    const list = await call<VacationListDto>("viewer", "GET", "/api/pipeline/vacations");
    expect(list.body.items.map((v) => v.userId).sort()).toEqual(["rep-1", "rep-2"]);

    expect((await call<VacationStatusDto>("admin", "DELETE", "/api/pipeline/vacations/rep-2")).body.active).toBe(false);
    expect((await call<VacationStatusDto>("rep1", "DELETE", "/api/pipeline/vacation/me")).body.active).toBe(false);
    expect((await call<VacationListDto>("rep1", "GET", "/api/pipeline/vacations")).body.items).toEqual([]);
  });

  it("açık lead'leri havuza bırakır; aynı anda üstlenen ikinci kişi ilkinin üstüne yazamaz", async () => {
    const mine = await call<{ lead: LeadDto }>("rep1", "POST", "/api/pipeline/leads", {
      fullName: "Tatil Lead",
      email: "tatil-lead@example.com",
      country: "TR",
    });
    expect(mine.body.lead.assignedUserId).toBe("rep-1");
    const before = await call<VacationStatusDto>("rep1", "GET", "/api/pipeline/vacation/me");
    expect(before.body.openLeadCount).toBeGreaterThan(0);

    const away = await call<VacationStatusDto>("rep1", "PUT", "/api/pipeline/vacation/me", {
      endsOn: null,
      releaseOpenLeads: true,
    });
    expect(away.body.released).toBe(before.body.openLeadCount);
    expect(away.body.openLeadCount).toBe(0);
    const id = mine.body.lead.id;
    expect((await call<LeadDetailDto>("rep2", "GET", `/api/pipeline/leads/${id}`)).body.lead.assignedUserId).toBeNull();

    const [a, b] = await Promise.all([
      call<LeadDto>("rep2", "POST", `/api/pipeline/leads/${id}/assign`, { toUserId: "rep-2" }),
      call<LeadDto>("rep1", "POST", `/api/pipeline/leads/${id}/assign`, { toUserId: "rep-1" }),
    ]);
    // İkinci istek ister koşullu güncellemede ister ilk okumada dursun, "az önce üstlenildi" (409) alır.
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect([a.body, b.body].map((x) => (x as unknown as ApiErrorDto).code)).toContain("assign.already_taken");
    const winner = a.status === 200 ? "rep-2" : "rep-1";
    const owner = (await call<LeadDetailDto>("admin", "GET", `/api/pipeline/leads/${id}`)).body.lead.assignedUserId;
    expect(owner).toBe(winner);

    await call("rep1", "DELETE", "/api/pipeline/vacation/me");
  });

  it("süresi dolan tatil zamanlı işte silinir", async () => {
    await app.db.query(
      "INSERT INTO user_vacations (user_id, ends_on, started_at, set_by, updated_at) VALUES ($1, $2::date, now(), $1, now())",
      ["rep-9", "2000-01-02"],
    );
    expect(await app.pipeline.vacations.expire()).toBe(1);
    expect(await app.db.query("SELECT 1 FROM user_vacations WHERE user_id = 'rep-9'")).toEqual([]);
  });
});

describe("havuzu dağıt (2026-12-10)", () => {
  it("yalnız yönetici; önizleme yazmaz; açık havuz lead'leri seçilen kişilere eşit gider", async () => {
    for (let i = 1; i <= 3; i++) {
      await call("admin", "POST", "/api/pipeline/leads", {
        fullName: `Dağıtım ${i}`,
        email: `dagitim-${i}@example.com`,
        assignedUserId: null,
      });
    }
    expect((await call("rep1", "POST", "/api/pipeline/pool/distribute", { userIds: ["rep-1"] })).status).toBe(403);
    const none = await call<ApiErrorDto>("admin", "POST", "/api/pipeline/pool/distribute", { userIds: [] });
    expect(none.status).toBe(422);
    expect(none.body.code).toBe("pool.users_required");

    const preview = await call<PoolDistributeResultDto>("admin", "POST", "/api/pipeline/pool/distribute", {
      userIds: ["rep-1", "rep-2"],
    });
    expect(preview.body.dryRun).toBe(true);
    const total = preview.body.total;
    expect(total).toBeGreaterThanOrEqual(3);

    const done = await call<PoolDistributeResultDto>("admin", "POST", "/api/pipeline/pool/distribute", {
      userIds: ["rep-1", "rep-2"],
      dryRun: false,
    });
    expect(done.status).toBe(200);
    expect(done.body.total + done.body.skipped).toBe(total);
    const c = done.body.byUser.map((u) => u.count);
    expect(Math.max(...c) - Math.min(...c)).toBeLessThanOrEqual(1);

    const again = await call<PoolDistributeResultDto>("admin", "POST", "/api/pipeline/pool/distribute", {
      userIds: ["rep-1"],
      dryRun: true,
    });
    expect(again.body.total).toBe(0);
  });
});
