import { NotFoundError, RuleError, err, ok, type Result } from "../../shared/kernel";
import {
  EXCEL_LOST_NOTE,
  STATUS_LOST_REASONS,
  isCustomerStatus,
  isWarningCode,
  stageForStatus,
  statusNeedsLost,
  type DomainEvent,
  type Lead,
  type StageCode,
  type StageContactInput,
} from "../domain";
import { bulkDetails } from "./actionLog";
import type { ChangeLeadStage } from "./changeLeadStage";
import { requireAdmin } from "./permissions";
import type { Actor, UseCaseDeps } from "./types";
import type { UndoStageChange } from "./undoStageChange";
import { loadActionableLead } from "./visibility";

/**
 * Müşteri durumu (Faz 7g, D1): Excel "Müşteri Durumu" sütunu. Yönetici, lead'in sahibi ya da havuz lead'inde satışçı
 * değiştirir (satışçıya atanır). Görüntüleyici api katmanında 403 alır.
 *
 * Pano kuralı (2026-12-01, ADR-0017): `applyStageRule` verilirse (arayüz isteği) olumlu durum lead'i
 * `stageForStatus` hedefine ileri taşır; aşama `ChangeLeadStage` ile değişir (platform olayları, 10 dakikalık "Geri al",
 * aşama kapısı). İçe aktarma ve Excel eşitlemesi bayrağı vermez: olumlu durum orada aşama üretmez (D10).
 *
 * "İlgisiz" (2026-12-03) açık lead'e yalnız Kaybedildi'ye geçişle yazılır: neden ve not (`lost`) zorunludur, eksikse
 * hiçbir şey yazılmaz. `fromExcel`: neden ve not sabittir, reklam sinyali gitmez. Kural verilmeden "İlgisiz" yazılamaz.
 *
 * `"unspecified"` (2026-12-03): istek kuralı söylemiyor, yani ekran eski sürümle açık kalmış. Durum lead'i ileri
 * taşıyacaksa hiçbir şey yazılmaz, `status.page_outdated` döner; aksi hâlde durum yalnız kaydedilirdi ve lead sessizce
 * geride kalırdı.
 */
export interface SetCustomerStatusInput {
  leadId: string;
  status: unknown;
  actor: Actor;
  applyStageRule?: boolean | "unspecified";
  /** Aşama kapısı: lead'in hiç temas kaydı yoksa geçiş için kanal ve zaman. */
  contact?: StageContactInput | null;
  /** "İlgisiz" için kayıp nedeni ve not. */
  lost?: { reasonCode: string | null; note: string | null } | null;
  /** Excel'den gelen değer: "İlgisiz" sabit neden ve notla, reklam sinyalsiz taşınır; öteki durumlar taşımaz. */
  fromExcel?: boolean;
  /** Toplu işlemin ortak numarası (işlem günlüğü). */
  batchId?: string | undefined;
  /** Toplu işlemde durumla gelen aşama değişikliğinin numarası; durum satırlarından ayrı toplanır. */
  stageBatchId?: string | undefined;
}

/** Durumla birlikte yapılan aşama değişikliği; "Geri al" bu `changeId` ile çağrılır. */
export interface StatusStageChange {
  changeId: string;
  from: StageCode;
  to: StageCode;
}

export type SetCustomerStatusResult = Lead & { stageChange: StatusStageChange | null };

export class SetCustomerStatus {
  constructor(
    private readonly deps: UseCaseDeps,
    private readonly stages?: { change: ChangeLeadStage; undo: UndoStageChange },
  ) {}

  async execute(input: SetCustomerStatusInput): Promise<Result<SetCustomerStatusResult, RuleError>> {
    const status = input.status === "" || input.status === undefined ? null : input.status;
    if (status !== null && !isCustomerStatus(status)) {
      return err(new RuleError("lead.customer_status", "Müşteri durumu listede yok.", { customerStatus: status }));
    }
    const { uow, clock } = this.deps;

    // 1. Aşama: kendi işlemiyle ve bütün kurallarıyla; durum yazılamazsa telafi edilir (Temas kaydet ile aynı yol).
    let stageChange: StatusStageChange | null = null;
    const lostReason = status === null ? undefined : STATUS_LOST_REASONS[status];
    const excelLost = input.fromExcel === true && lostReason !== undefined;
    const rule = excelLost || (input.applyStageRule ?? false);
    if (status !== null && (rule || lostReason !== undefined)) {
      const before = await uow.run((repos) => loadActionableLead(repos, input.leadId, input.actor));
      if (!before.ok) return before;
      const { currentStage } = before.value;
      const needsLost = statusNeedsLost(status, currentStage);
      const target = needsLost || before.value.customerStatus !== status ? stageForStatus(status, currentStage) : null;
      if (needsLost && (!rule || !this.stages)) {
        return err(
          new RuleError("status.lost_required", "İlgisiz lead Kaybedildi olur: kayıp nedeni ve not girin.", {
            leadId: input.leadId,
          }),
        );
      }
      if (target && rule === "unspecified") {
        return err(
          // Eski ekranın sözlüğünde bu kod yok, bu metin olduğu gibi görünür: iki dilde.
          new RuleError(
            "status.page_outdated",
            "Sayfa eski sürümde, durum kaydedilmedi. Sayfayı yenileyin (F5). / Outdated page, status not saved. Refresh the page (F5).",
            { leadId: input.leadId },
          ),
        );
      }
      if (target && rule && this.stages) {
        const changed = await this.stages.change.execute({
          leadId: input.leadId,
          target,
          actor: input.actor,
          requireContact: !input.actor.isAdmin,
          contact: input.contact ?? null,
          batchId: input.stageBatchId,
          ...(target === "LOST"
            ? {
                lostReasonCode: excelLost ? (lostReason ?? null) : (input.lost?.reasonCode ?? null),
                lostNote: excelLost ? EXCEL_LOST_NOTE : (input.lost?.note ?? null),
                requireLostNote: !input.actor.isAdmin,
                noPlatformEvents: excelLost,
              }
            : {}),
        });
        if (!changed.ok) return changed;
        stageChange = { changeId: changed.value.changeId, from: currentStage, to: target };
      }
    }
    const compensate = async () => {
      if (!stageChange || !this.stages) return;
      const undone = await this.stages.undo.execute({
        leadId: input.leadId,
        actor: input.actor,
        changeId: stageChange.changeId,
        compensates: true,
      });
      if (!undone.ok) {
        this.deps.logger.warn("durum telafisi: aşama geri alınamadı", {
          leadId: input.leadId,
          code: undone.error.code,
        });
      }
    };

    // 2. Durum ve atama tek işlemde.
    let out: Result<{ lead: Lead; events: DomainEvent[] }, RuleError>;
    try {
      out = await uow.run(async (repos): Promise<Result<{ lead: Lead; events: DomainEvent[] }, RuleError>> => {
        const loaded = await loadActionableLead(repos, input.leadId, input.actor);
        if (!loaded.ok) return loaded;
        const lead = loaded.value;
        const now = clock.now();
        const events: DomainEvent[] = [];
        const changed = lead.customerStatus !== status;
        if (changed) await repos.leads.setCustomerStatus(lead.id, status, now);
        let assignedUserId = lead.assignedUserId;
        if (assignedUserId === null && !input.actor.isAdmin) {
          assignedUserId = input.actor.userId;
          await repos.leads.updateAssignee(lead.id, assignedUserId, now);
          events.push({
            type: "LeadAssigned",
            leadId: lead.id,
            from: null,
            to: assignedUserId,
            actorUserId: input.actor.userId,
            occurredAt: now,
          });
        }
        if (changed) {
          await this.deps.actions?.record(
            {
              actor: input.actor,
              action: "lead.status_changed",
              lead,
              details: {
                status,
                ...(stageChange ? { stage: stageChange.to } : {}),
                ...bulkDetails(input.batchId),
              },
            },
            repos,
          );
        }
        return ok({ lead: { ...lead, customerStatus: status, assignedUserId, updatedAt: now }, events });
      });
    } catch (e) {
      await compensate();
      throw e;
    }
    if (!out.ok) {
      await compensate();
      return out;
    }
    if (out.value.events.length) await this.deps.events.publish(out.value.events);
    this.deps.logger.info("müşteri durumu değişti", {
      leadId: out.value.lead.id,
      customerStatus: status,
      stageChangeId: stageChange?.changeId ?? null,
      actorUserId: input.actor.userId,
    });
    return ok({ ...out.value.lead, stageChange });
  }
}
export interface CheckWarningInput {
  leadId: string;
  code: unknown;
  checked: boolean;
  actor: Actor;
}

/** Veri uyarısını "Kontrol edildi" yapar ya da geri alır (D6): yalnız yönetici; idempotent. */
export class CheckWarning {
  constructor(private readonly deps: UseCaseDeps) {}

  async execute(input: CheckWarningInput): Promise<Result<Lead, RuleError>> {
    const allowed = requireAdmin(input.actor, "warnings");
    if (!allowed.ok) return allowed;
    if (!isWarningCode(input.code)) {
      return err(new RuleError("warning.code", "Bilinmeyen uyarı kodu.", { code: input.code }));
    }
    const code = input.code;
    return this.deps.uow.run(async (repos): Promise<Result<Lead, RuleError>> => {
      const lead = await repos.leads.findById(input.leadId);
      if (!lead) return err(new NotFoundError("Lead", input.leadId));
      const has = lead.checkedWarnings.includes(code);
      if (has === input.checked) return ok(lead);
      const codes = input.checked ? [...lead.checkedWarnings, code] : lead.checkedWarnings.filter((c) => c !== code);
      const now = this.deps.clock.now();
      await repos.leads.setCheckedWarnings(lead.id, codes, now);
      await this.deps.actions?.record(
        {
          actor: input.actor,
          action: input.checked ? "warning.checked" : "warning.unchecked",
          lead,
          details: { code },
        },
        repos,
      );
      return ok({ ...lead, checkedWarnings: codes, updatedAt: now });
    });
  }
}
