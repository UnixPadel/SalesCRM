import { api, ApiError } from "../data/api";
import type {
  ActivityDto,
  AddActivityBody,
  ApiErrorDto,
  AssignBody,
  BoardDto,
  BulkAssignBody,
  BulkResultDto,
  BulkStageBody,
  BulkStageResultDto,
  BulkStatusBody,
  BulkUndoBody,
  ChangeStageBody,
  CreateLeadBody,
  DeleteLeadBody,
  LeadDetailDto,
  LeadDto,
  LeadListDto,
  NotificationsDto,
  OrganizationBody,
  OrganizationDto,
  OrganizationSummaryDto,
  PersonSummaryDto,
  ReferenceDto,
  ReportDto,
  SearchDto,
  StageCodeDto,
  TodayDto,
  UpdateActivityBody,
  UpdateContactBody,
  UpdateLeadBody,
} from "../modules/sales-pipeline/api/dto";
import type {
  StProformaOrdersDto,
  StProformaSentBody,
  StProformaSentDto,
} from "../modules/sales-pipeline/api/dto.stProforma";

const BASE = "/api/pipeline";

/** API hata kodu (ör. "stage.backward"); çeviri anahtarı "err.<code>". */
export class PipelineError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Pipeline API çağrısı (özellik modülleri — temas, liste, rapor — kendi istemcilerini bunun üstüne kurar). */
export async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  try {
    return await api<T>(method, BASE + path, body);
  } catch (e) {
    if (e instanceof ApiError) {
      throw new PipelineError(
        e.status,
        e.status === 0 ? "network" : (e.code ?? "internal"),
        e.message,
        e.details ?? {},
      );
    }
    throw e;
  }
}

export const pipelineApi = {
  reference: () => call<ReferenceDto>("GET", "/reference"),
  list: (p: { stage?: StageCodeDto; q?: string; includeTest?: boolean; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (p.stage) qs.set("stage", p.stage);
    if (p.limit) qs.set("limit", String(p.limit));
    if (p.q) qs.set("q", p.q);
    if (p.includeTest) qs.set("includeTest", "1");
    const s = qs.toString();
    return call<LeadListDto[]>("GET", "/leads" + (s ? "?" + s : ""));
  },
  /** Pano (Faz 6b): filtreler sunucuda, kolon istatistikleri aynı kümeden. */
  board: (
    p: {
      owner?: string | undefined;
      country?: string | undefined;
      source?: string | undefined;
      rotting?: boolean | undefined;
      never?: boolean | undefined;
      hot?: boolean | undefined;
      warning?: boolean | undefined;
      includeTest?: boolean | undefined;
      /** "Eskileri göster" (2026-12-01). */
      old?: boolean | undefined;
    } = {},
  ) => {
    const qs = new URLSearchParams();
    if (p.owner) qs.set("owner", p.owner);
    if (p.country) qs.set("country", p.country);
    if (p.source) qs.set("source", p.source);
    if (p.rotting) qs.set("rotting", "1");
    if (p.never) qs.set("contact", "never");
    if (p.hot) qs.set("hot", "1");
    if (p.warning) qs.set("warning", "1");
    if (p.includeTest) qs.set("includeTest", "1");
    if (p.old) qs.set("old", "1");
    const s = qs.toString();
    return call<BoardDto>("GET", "/board" + (s ? "?" + s : ""));
  },
  get: (id: string) => call<LeadDetailDto>("GET", `/leads/${encodeURIComponent(id)}`),
  update: (id: string, body: UpdateLeadBody) => call<LeadDto>("PATCH", `/leads/${encodeURIComponent(id)}`, body),
  create: (body: CreateLeadBody) =>
    call<{ lead: LeadDto; created: boolean; personMatched: boolean }>("POST", "/leads", body),
  changeStage: (id: string, body: ChangeStageBody) =>
    call<{ lead: LeadDto; changeId: string }>("POST", `/leads/${encodeURIComponent(id)}/stage`, body),
  // Kuruluşlar ve kişiler (Faz 6d)
  organizations: (p: { q?: string | undefined; archived?: boolean | undefined } = {}) => {
    const qs = new URLSearchParams();
    if (p.q) qs.set("q", p.q);
    // Faz 7d: arşivlenenler yalnız istenirse gelir.
    if (p.archived) qs.set("archived", "1");
    const s = qs.toString();
    return call<OrganizationSummaryDto[]>("GET", "/organizations" + (s ? "?" + s : ""));
  },
  createOrganization: (body: OrganizationBody) => call<OrganizationDto>("POST", "/organizations", body),
  updateOrganization: (id: string, body: OrganizationBody) =>
    call<OrganizationDto>("PATCH", `/organizations/${encodeURIComponent(id)}`, body),
  persons: (p: { q?: string | undefined; organizationId?: string | undefined } = {}) => {
    const qs = new URLSearchParams();
    if (p.q) qs.set("q", p.q);
    if (p.organizationId) qs.set("organizationId", p.organizationId);
    const s = qs.toString();
    return call<PersonSummaryDto[]>("GET", "/persons" + (s ? "?" + s : ""));
  },
  updateContact: (id: string, body: UpdateContactBody) =>
    call<LeadDto>("PATCH", `/leads/${encodeURIComponent(id)}/contact`, body),
  search: (q: string) => call<SearchDto>("GET", "/search?q=" + encodeURIComponent(q)),
  // Raporlar (Faz 6c)
  reports: (months: number) => call<ReportDto>("GET", `/reports?months=${months}`),
  // Aktiviteler (Faz 6a)
  today: () => call<TodayDto>("GET", "/activities/today"),
  addActivity: (leadId: string, body: AddActivityBody) =>
    call<ActivityDto>("POST", `/leads/${encodeURIComponent(leadId)}/activities`, body),
  setActivityDone: (id: string, done: boolean) =>
    call<ActivityDto>("POST", `/activities/${encodeURIComponent(id)}/done`, { done }),
  deleteActivity: (id: string) => call<void>("DELETE", `/activities/${encodeURIComponent(id)}`),
  /** Açık işi (sahibi) ya da tamamlanmış temayı (yönetici) düzenler; yalnız gönderilen alanlar değişir. */
  updateActivity: (id: string, body: UpdateActivityBody) =>
    call<ActivityDto>("PATCH", `/activities/${encodeURIComponent(id)}`, body),
  // UnixPadelST proforma işareti (2026-12-10): "Sıcak lead"e taşırken sorulur.
  stProformaOrders: (id: string) =>
    call<StProformaOrdersDto>("GET", `/leads/${encodeURIComponent(id)}/st-proforma-orders`),
  stProformaSent: (id: string, orderIds: number[]) =>
    call<StProformaSentDto>("POST", `/leads/${encodeURIComponent(id)}/st-proforma-sent`, {
      orderIds,
    } satisfies StProformaSentBody),
  undo: (id: string) =>
    call<{ lead: LeadDto; revertedTo: StageCodeDto }>("POST", `/leads/${encodeURIComponent(id)}/undo`),
  assign: (id: string, body: AssignBody) => call<LeadDto>("POST", `/leads/${encodeURIComponent(id)}/assign`, body),
  // Toplu işlem (2026-12-22): Bugün ve Lead Listesi'nde seçilen lead'ler.
  bulkStage: (body: BulkStageBody) => call<BulkStageResultDto>("POST", "/bulk/stage", body),
  bulkStatus: (body: BulkStatusBody) => call<BulkStageResultDto>("POST", "/bulk/status", body),
  bulkUndo: (body: BulkUndoBody) => call<BulkResultDto>("POST", "/bulk/undo", body),
  bulkAssign: (body: BulkAssignBody) => call<BulkResultDto>("POST", "/bulk/assign", body),
  // Lead silme (yalnız yönetici; "çöp kutusu", geri alınabilir).
  deleteLead: (id: string, reason: string) =>
    call<LeadDto>("DELETE", `/leads/${encodeURIComponent(id)}`, { reason } satisfies DeleteLeadBody),
  restoreLead: (id: string) => call<LeadDto>("POST", `/leads/${encodeURIComponent(id)}/restore`),
  deletedLeads: () => call<LeadDto[]>("GET", "/deleted-leads"),
  notifications: () => call<NotificationsDto>("GET", "/notifications?limit=30"),
  markRead: (id: string) => call<{ ok: true }>("POST", `/notifications/${encodeURIComponent(id)}/read`),
  markAllRead: () => call<{ marked: number }>("POST", "/notifications/read-all"),
};

export type { ApiErrorDto };
