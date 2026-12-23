import { NotFoundError, RuleError, err, ok, type Result } from "../../shared/kernel";
import { contactedCannotBeNew, keptAfterUndo, planUndo, statusNeedsLost, type Lead, type StageCode } from "../domain";
import { bulkDetails } from "./actionLog";
import type { Actor, UseCaseDeps } from "./types";
import { canAct } from "./visibility";

export interface UndoStageChangeInput {
  leadId: string;
  actor: Actor;
  /** Faz 7g: yalnız bu değişiklik (temas kaydı ve telafi); son değişiklik başkasıysa `undo.stale`. */
  changeId?: string | undefined;
  /** Bu değişiklikle birlikte silinecek temas kaydı; "temas var" sayılmaz. */
  removedLogId?: string | undefined;
  /** Yarıda kalan işlemin telafisi: lead işlemden önceki haline döner, temas denetimi yapılmaz. */
  compensates?: boolean | undefined;
  /** Toplu geri almanın ortak numarası (işlem günlüğü). */
  batchId?: string | undefined;
}

export interface UndoStageChangeResult {
  lead: Lead;
  changeId: string;
  revertedTo: StageCode;
}

/** 10 dakikalık geri al: olaylar silinmez (undone_at), outbox satırları skipped olur, aşama geri döner. */
export class UndoStageChange {
  constructor(private readonly deps: UseCaseDeps) {}

  async execute(input: UndoStageChangeInput): Promise<Result<UndoStageChangeResult, RuleError>> {
    const { uow, clock, undoWindowMs } = this.deps;
    const outcome = await uow.run(async (repos): Promise<Result<UndoStageChangeResult, RuleError>> => {
      const lead = await repos.leads.findById(input.leadId);
      if (!lead) return err(new NotFoundError("Lead", input.leadId));
      if (!canAct(lead, input.actor)) {
        return err(new RuleError("lead.forbidden", "Bu lead başka bir satışçıya ait.", { leadId: lead.id }));
      }
      const now = clock.now();
      const events = await repos.stageEvents.listByLead(lead.id);
      const plan = planUndo({
        events,
        now,
        windowMs: undoWindowMs,
        actorUserId: input.actor.userId,
        actorIsAdmin: input.actor.isAdmin,
        changeId: input.changeId,
      });
      if (!plan.ok) return plan;
      if (plan.value.revertTo === "NEW" && !input.compensates) {
        // Aşama penceresinde yazılan temas bu geri almayla silinir; geri kalan temas lead'i Yeni lead'e bırakmaz.
        const all = await repos.activities.listByLead(lead.id);
        const allowed = contactedCannotBeNew(
          plan.value.revertTo,
          keptAfterUndo(all, plan.value.changeId, input.removedLogId),
          events,
        );
        if (!allowed.ok) return allowed;
      }

      await repos.stageEvents.markUndone(plan.value.eventIds, now, input.actor.userId);
      await repos.outbox.skipForEvents(plan.value.eventIds, "undone");
      // Kural 2'nin tersi: o değişiklikle otomatik açılan takip aktivitesi de gider.
      await repos.activities.removeAutoCreatedByChange(plan.value.changeId);
      // Aşama kapısının yazdığı temas da gider (aşama penceresinde girilen kanal ve tarih).
      await repos.activities.removeStageContactByChange(plan.value.changeId);
      await repos.leads.updateStage(lead.id, plan.value.revertTo, now);
      // Açık aşamada "İlgisiz" kalmaz (2026-12-03); önceki durumu "Geri al" düğmesi ya da temas kaydı yazar.
      const reset = statusNeedsLost(lead.customerStatus, plan.value.revertTo);
      if (reset) await repos.leads.setCustomerStatus(lead.id, null, now);
      await this.deps.actions?.record(
        {
          actor: input.actor,
          action: "stage.undone",
          lead,
          details: {
            to: plan.value.revertTo,
            ...(input.batchId ? { ...bulkDetails(input.batchId), owner: lead.assignedUserId } : {}),
          },
        },
        repos,
      );
      return ok({
        lead: {
          ...lead,
          currentStage: plan.value.revertTo,
          customerStatus: reset ? null : lead.customerStatus,
          updatedAt: now,
        },
        changeId: plan.value.changeId,
        revertedTo: plan.value.revertTo,
      });
    });

    if (!outcome.ok) return outcome;
    await this.deps.events.publish([
      {
        type: "LeadStageChangeUndone",
        leadId: outcome.value.lead.id,
        changeId: outcome.value.changeId,
        revertedTo: outcome.value.revertedTo,
        actorUserId: input.actor.userId,
        occurredAt: outcome.value.lead.updatedAt,
      },
    ]);
    this.deps.logger.info("aşama değişikliği geri alındı", {
      leadId: outcome.value.lead.id,
      changeId: outcome.value.changeId,
      revertedTo: outcome.value.revertedTo,
    });
    return outcome;
  }
}
