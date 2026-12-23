/**
 * Toplu işlem (2026-12-22): Bugün ve Lead Listesi'nde seçilen lead'ler tek istekle değişir.
 *
 *  - Aşama ve geri al: kural burada yeniden yazılmaz, her lead için `ChangeLeadStage` / `UndoStageChange` çağrılır. Her
 *    lead kendi transaction'ındadır: biri reddedilirse (kapanmış, başkasının, temas kaydı yok) atlanır, ötekiler sürer.
 *    Yalnız ileri taşır; yönetici de toplu işlemle geri çekemez. Kazanıldı toplu yapılmaz (tutar lead başınadır).
 *  - Müşteri durumu (2026-12-23): her lead için `SetCustomerStatus`, tekli değişiklikle aynı kural: olumlu durum
 *    Üzerinde çalışılıyor'a, "İlgisiz" neden ve notla Kaybedildi'ye taşır; kapanmış lead'de yalnız durum yazılır.
 *  - Sorumlu değiştirme (yalnız yönetici): tek transaction; lead başına bildirim gitmez, kişi tek özet alır.
 *
 * İşlem numarası (`batchId`): arayüz büyük seçimi parçalar hâlinde yollar ve hepsinde aynı numarayı verir; günlükte
 * bütün parçalar tek satır olur. Numaranın başına işlem türü eklenir: aynı numarayla gelen başka bir işlem ayrı satırdır.
 *
 * Atlananlarda yalnız kimlik ve neden döner; adı arayüz kendi listesinden yazar (görünmeyen lead'in adı sızmaz).
 */
import { RuleError, err, ok, type Result } from "../../shared/kernel";
import {
  isCustomerStatus,
  statusNeedsLost,
  type CustomerStatus,
  type DomainEvent,
  type Lead,
  type StageCode,
} from "../domain";
import { bulkDetails, isUuid } from "./actionLog";
import type { ChangeLeadStage } from "./changeLeadStage";
import type { SetCustomerStatus } from "./leadStatus";
import { requireAdmin } from "./permissions";
import type { Actor, UseCaseDeps } from "./types";
import type { UndoStageChange } from "./undoStageChange";
import { loadActionableLead } from "./visibility";

/** Bir istekteki en çok lead: aşama işlemi lead başına transaction'dır, arayüz büyük seçimi parçalar hâlinde yollar. */
export const BULK_STAGE_MAX = 50;
export const BULK_ASSIGN_MAX = 2000;
/** Toplu taşınabilen aşamalar. */
export const BULK_STAGES: readonly StageCode[] = ["CONTACTED", "QUALIFIED", "PROPOSAL", "LOST"];

/** İsteğin kendisiyle ilgili hatalar: hiçbir lead'de geçmez, bu yüzden atlama değil ret olur. */
const REQUEST_ERRORS: ReadonlySet<string> = new Set([
  "stage.reason_required",
  "stage.reason_unknown",
  "stage.note_required",
  "stage.note_too_long",
]);

export interface BulkSkipped {
  leadId: string;
  /** Neden: tekli işlemin hata kodu. */
  code: string;
}

export interface BulkStageInput {
  leadIds: unknown;
  target: StageCode;
  actor: Actor;
  lostReasonCode?: string | null;
  lostNote?: string | null;
  requireLostNote?: boolean;
  requireContact?: boolean;
  /** Üzerinde çalışılıyor: hepsine yazılacak müşteri durumu; verilmezse durumlar değişmez. */
  customerStatus?: unknown;
  /** İşlem numarası (UUID); verilmezse bu istek tek başına bir işlem sayılır. */
  batchId?: unknown;
}

export interface BulkStatusInput {
  leadIds: unknown;
  /** null = durum boşaltılır. */
  status: unknown;
  actor: Actor;
  /** "İlgisiz": açık lead'lerin hepsine yazılacak kayıp nedeni ve not. */
  lost?: { reasonCode: string | null; note: string | null } | null;
  batchId?: unknown;
}

export interface BulkStageDone {
  leadId: string;
  /** null: yalnız müşteri durumu değişti, aşama aynı kaldı. */
  changeId: string | null;
  /** Müşteri durumu değiştiyse eskisi: "Geri al" bunu geri yazar. */
  previousStatus?: CustomerStatus | null;
  /** Aşama değişmediyse yazılan durum: "Geri al" yalnız lead hâlâ bu durumdaysa çalışır. */
  status?: CustomerStatus | null;
}

export interface BulkStageResult {
  done: BulkStageDone[];
  skipped: BulkSkipped[];
}

export interface BulkUndoInput {
  items: readonly { leadId: string; changeId: string | null; previousStatus?: unknown; status?: unknown }[];
  actor: Actor;
  batchId?: unknown;
}

export interface BulkUndoResult {
  done: string[];
  skipped: BulkSkipped[];
}

export interface BulkAssignInput {
  leadIds: unknown;
  /** null = ortak havuza bırak. */
  toUserId: string | null;
  actor: Actor;
  batchId?: unknown;
}

export interface BulkAssignResult {
  done: string[];
  skipped: BulkSkipped[];
}

export class BulkLeads {
  constructor(
    private readonly deps: UseCaseDeps,
    private readonly commands: { change: ChangeLeadStage; undo: UndoStageChange; status: SetCustomerStatus },
  ) {}

  async changeStage(input: BulkStageInput): Promise<Result<BulkStageResult, RuleError>> {
    if (!BULK_STAGES.includes(input.target)) {
      return err(new RuleError("bulk.target", "Bu aşamaya toplu taşıma yapılmaz.", { target: input.target }));
    }
    const ids = leadIdsOf(input.leadIds, BULK_STAGE_MAX);
    if (!ids.ok) return ids;
    const status = input.target === "QUALIFIED" ? (input.customerStatus ?? null) : null;
    if (status !== null && (!isCustomerStatus(status) || statusNeedsLost(status, input.target))) {
      return err(new RuleError("lead.customer_status", "Müşteri durumu listede yok.", { customerStatus: status }));
    }

    const batchId = this.batch(input.target, input.batchId);
    const out: BulkStageResult = { done: [], skipped: [] };
    for (const leadId of ids.value) {
      const r = await this.guard(leadId, () =>
        this.commands.change.execute({
          leadId,
          target: input.target,
          actor: input.actor,
          lostReasonCode: input.lostReasonCode ?? null,
          lostNote: input.lostNote ?? null,
          requireLostNote: input.requireLostNote === true,
          requireContact: input.requireContact === true,
          forwardOnly: true,
          batchId,
        }),
      );
      if (!r.ok) {
        if (REQUEST_ERRORS.has(r.error.code)) return r;
        out.skipped.push({ leadId, code: r.error.code });
        continue;
      }
      const done: BulkStageDone = { leadId, changeId: r.value.changeId };
      const before = r.value.lead.customerStatus;
      if (status !== null && before !== status) {
        // Aşama geçti; durum yazılamasa da lead taşınmış sayılır (tekli pencereyle aynı sıra).
        const saved = await this.guard(leadId, () =>
          this.commands.status.execute({ leadId, status, actor: input.actor, applyStageRule: false, batchId }),
        );
        if (saved.ok) done.previousStatus = before;
      }
      out.done.push(done);
    }
    this.deps.logger.info("toplu aşama değişikliği", {
      to: input.target,
      done: out.done.length,
      skipped: out.skipped.length,
      actorUserId: input.actor.userId,
    });
    return ok(out);
  }

  async changeStatus(input: BulkStatusInput): Promise<Result<BulkStageResult, RuleError>> {
    const { actor, status } = input;
    if (status !== null && !isCustomerStatus(status)) {
      return err(new RuleError("lead.customer_status", "Müşteri durumu listede yok.", { customerStatus: status }));
    }
    const ids = leadIdsOf(input.leadIds, BULK_STAGE_MAX);
    if (!ids.ok) return ids;

    const out: BulkStageResult = { done: [], skipped: [] };
    const leads: Lead[] = [];
    for (const leadId of ids.value) {
      const r = await this.guard(leadId, () => this.deps.uow.run((repos) => loadActionableLead(repos, leadId, actor)));
      if (!r.ok) out.skipped.push({ leadId, code: r.error.code });
      else if (r.value.customerStatus === status && !statusNeedsLost(status, r.value.currentStage)) {
        out.skipped.push({ leadId, code: "bulk.same_status" });
      } else leads.push(r.value);
    }
    // Neden isteyen lead'ler önce: neden ya da not eksikse istek hiçbir lead değişmeden reddedilir.
    const needsLost = (l: Lead) => statusNeedsLost(status, l.currentStage);
    const batchId = this.batch(`status:${status ?? ""}`, input.batchId);
    const stageBatchId = this.batch(`status-stage:${status ?? ""}`, input.batchId);
    for (const lead of [...leads.filter(needsLost), ...leads.filter((l) => !needsLost(l))]) {
      const r = await this.guard(lead.id, () =>
        this.commands.status.execute({
          leadId: lead.id,
          status,
          actor,
          applyStageRule: true,
          lost: input.lost ?? null,
          batchId,
          stageBatchId,
        }),
      );
      if (!r.ok) {
        if (REQUEST_ERRORS.has(r.error.code)) return r;
        out.skipped.push({ leadId: lead.id, code: r.error.code });
        continue;
      }
      const changeId = r.value.stageChange?.changeId ?? null;
      out.done.push({
        leadId: lead.id,
        changeId,
        previousStatus: lead.customerStatus,
        ...(changeId === null ? { status } : {}),
      });
    }
    this.deps.logger.info("toplu müşteri durumu değişikliği", {
      customerStatus: status,
      done: out.done.length,
      skipped: out.skipped.length,
      actorUserId: actor.userId,
    });
    return ok(out);
  }

  /** Toplu değişikliğin geri alınması: yalnız o değişiklik (`changeId`); arada yeniden değişen lead'e dokunulmaz. */
  async undo(input: BulkUndoInput): Promise<Result<BulkUndoResult, RuleError>> {
    const byId = new Map(input.items.map((x) => [x.leadId, x]));
    const ids = leadIdsOf([...byId.keys()], BULK_STAGE_MAX);
    if (!ids.ok) return ids;
    const batchId = this.batch("undo", input.batchId);
    const statusBatchId = this.batch("undo-status", input.batchId);
    const out: BulkUndoResult = { done: [], skipped: [] };
    for (const leadId of ids.value) {
      const item = byId.get(leadId)!;
      const { changeId } = item;
      if (changeId === null) {
        const r = await this.guard(leadId, () => this.undoStatus(item, input.actor, statusBatchId));
        if (r.ok) out.done.push(leadId);
        else out.skipped.push({ leadId, code: r.error.code });
        continue;
      }
      const r = await this.guard(leadId, () =>
        this.commands.undo.execute({ leadId, actor: input.actor, changeId, batchId }),
      );
      if (!r.ok) {
        out.skipped.push({ leadId, code: r.error.code });
        continue;
      }
      if (item.previousStatus !== undefined) {
        await this.guard(leadId, () =>
          this.commands.status.execute({
            leadId,
            status: item.previousStatus,
            actor: input.actor,
            applyStageRule: false,
            batchId,
          }),
        );
      }
      out.done.push(leadId);
    }
    this.deps.logger.info("toplu aşama değişikliği geri alındı", {
      done: out.done.length,
      skipped: out.skipped.length,
      actorUserId: input.actor.userId,
    });
    return ok(out);
  }

  async assign(input: BulkAssignInput): Promise<Result<BulkAssignResult, RuleError>> {
    const allowed = requireAdmin(input.actor, "assign");
    if (!allowed.ok) return allowed;
    const ids = leadIdsOf(input.leadIds, BULK_ASSIGN_MAX);
    if (!ids.ok) return ids;
    const { toUserId } = input;
    if (toUserId !== null) {
      const active = (await this.deps.team?.activeSalesUserIds()) ?? null;
      if (active && !active.includes(toUserId)) {
        return err(
          new RuleError("pool.user_not_sales", "Yalnız aktif satış kullanıcılarına dağıtılabilir.", {
            userId: toUserId,
          }),
        );
      }
    }
    const batchId = this.batch(`assign:${toUserId ?? ""}`, input.batchId);
    const now = this.deps.clock.now();
    const { result, events } = await this.deps.uow.run(async (repos) => {
      const byId = new Map((await repos.leads.list({ includeTest: true })).map((l) => [l.id, l]));
      const result: BulkAssignResult = { done: [], skipped: [] };
      const events: DomainEvent[] = [];
      for (const leadId of ids.value) {
        const lead = byId.get(leadId);
        const from = lead?.assignedUserId ?? null;
        if (!lead) {
          result.skipped.push({ leadId, code: "not_found" });
          continue;
        }
        if (from === toUserId) {
          result.skipped.push({ leadId, code: "bulk.same_owner" });
          continue;
        }
        if (from === null && toUserId !== null) {
          if (!(await repos.leads.claimFromPool(leadId, toUserId, now))) {
            result.skipped.push({ leadId, code: "assign.already_taken" });
            continue;
          }
        } else {
          await repos.leads.updateAssignee(leadId, toUserId, now);
        }
        await this.deps.actions?.record(
          {
            actor: input.actor,
            action: "lead.assigned",
            lead,
            details: { from, to: toUserId, ...bulkDetails(batchId) },
          },
          repos,
        );
        result.done.push(leadId);
        events.push({
          type: "LeadAssigned",
          leadId,
          from,
          to: toUserId,
          actorUserId: input.actor.userId,
          occurredAt: now,
          bulk: true,
        });
      }
      return { result, events };
    });
    this.deps.logger.info("toplu sorumlu değişikliği", {
      to: toUserId,
      done: result.done.length,
      skipped: result.skipped.length,
      actorUserId: input.actor.userId,
    });
    if (events.length) await this.deps.events.publish(events);
    if (toUserId !== null && result.done.length) {
      await this.deps.poolAlerts
        ?.leadsAssigned({ userId: toUserId, count: result.done.length, actorUserId: input.actor.userId })
        .catch((error: unknown) => this.deps.logger.warn("toplu atama bildirimi yazılamadı", { error }));
    }
    return ok(result);
  }

  /** Aşaması değişmeyen lead'de yalnız durum geri yazılır; arada yeniden değişmişse dokunulmaz. */
  private async undoStatus(
    item: BulkUndoInput["items"][number],
    actor: Actor,
    batchId: string,
  ): Promise<Result<unknown, RuleError>> {
    const { leadId } = item;
    const lead = await this.deps.uow.run((repos) => loadActionableLead(repos, leadId, actor));
    if (!lead.ok) return lead;
    if (item.previousStatus === undefined || lead.value.customerStatus !== (item.status ?? null)) {
      return err(new RuleError("bulk.status_stale", "Müşteri durumu sonradan yeniden değişti.", { leadId }));
    }
    return this.commands.status.execute({
      leadId,
      status: item.previousStatus,
      actor,
      applyStageRule: false,
      batchId,
    });
  }

  private batch(kind: string, raw: unknown): string {
    return `${kind}:${isUuid(raw) ? raw.toLowerCase() : this.deps.ids.next()}`;
  }

  /**
   * Beklenmeyen hata (ör. bağlantı koptu) yalnız o lead'i atlatır: istek yarıda düşseydi arayüz o ana kadar değişen
   * lead'leri bilemez, geri alamazdı.
   */
  private async guard<T>(leadId: string, run: () => Promise<Result<T, RuleError>>): Promise<Result<T, RuleError>> {
    try {
      return await run();
    } catch (error) {
      this.deps.logger.error("toplu işlem: lead işlenemedi", { leadId, error });
      return err(new RuleError("internal", "Beklenmeyen hata. Lütfen tekrar deneyin.", { leadId }));
    }
  }
}

/** Tekilleştirilmiş kimlikler; boş ya da sınırı aşan istek reddedilir. */
function leadIdsOf(raw: unknown, max: number): Result<string[], RuleError> {
  const ids = [...new Set((Array.isArray(raw) ? raw : []).filter((v): v is string => typeof v === "string" && !!v))];
  if (!ids.length) return err(new RuleError("bulk.empty", "En az bir lead seçin.", {}));
  if (ids.length > max) {
    return err(new RuleError("bulk.too_many", "Tek seferde bu kadar çok lead değiştirilemez.", { max }));
  }
  return ok(ids);
}
