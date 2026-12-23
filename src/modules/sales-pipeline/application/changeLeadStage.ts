import { NotFoundError, RuleError, err, ok, type Result } from "../../shared/kernel";
import {
  DEFAULT_SUBJECTS,
  DEFAULT_TIME_ZONE,
  NO_CONTACT_FIELDS,
  contactedCannotBeNew,
  impliesContact,
  isTerminal,
  lostReturnOf,
  planRollback,
  planStageChange,
  stageIndex,
  statusNeedsLost,
  validateStageContact,
  type Activity,
  type DomainEvent,
  type Lead,
  type StageCode,
  type StageContactInput,
  type StageEvent,
  type ValidContact,
} from "../domain";
import { bulkDetails } from "./actionLog";
import type { Actor, UseCaseDeps } from "./types";
import { canAct } from "./visibility";

export interface ChangeLeadStageInput {
  leadId: string;
  target: StageCode;
  actor: Actor;
  value?: { amount: number; currency: string } | null;
  lostReasonCode?: string | null;
  /** Kaybedildi açıklaması; `requireLostNote` ile zorunlu olur (arayüz isteği). */
  lostNote?: string | null;
  requireLostNote?: boolean;
  qualificationAnswers?: Partial<Record<string, boolean>> | null;
  /** Nitelikli ayrıntıları (ham); `requireQualificationDetails` ile zorunlu olur (arayüz isteği). */
  qualificationDetails?: unknown;
  requireQualificationDetails?: boolean;
  /**
   * Aşama kapısı (arayüz isteği): hiç temas kaydı olmayan lead temas gerektiren aşamaya geçerken `contact` zorunlu
   * olur ve temas aynı işlemde yazılır. İçe aktarma ve "Temas kaydet" bunu istemez (temaslarını kendileri yazar).
   */
  requireContact?: boolean;
  contact?: StageContactInput | null;
  /** Excel ve toplu düzeltme: reklam platformlarına sinyal (outbox satırı) yazılmaz. */
  noPlatformEvents?: boolean;
  /** Toplu işlem: yönetici de yalnız ileri taşır; geri çekme dalına girilmez (`stage.backward` / `stage.terminal`). */
  forwardOnly?: boolean;
  /** Toplu işlemin ortak numarası: günlükte tek satırda toplanır, zaman çizelgesinde "Toplu işlem" yazar. */
  batchId?: string | undefined;
}

export interface ChangeLeadStageResult {
  lead: Lead;
  changeId: string;
  events: StageEvent[];
  /** Havuzdaki lead'i değiştiren satışçı onu üstlenmiş olur. */
  assignedTo: string | null;
  /** Aşama kapısının yazdığı temas; kapı çalışmadıysa null. */
  contact: Activity | null;
  /** Yönetici geri çekmesi: sonraki aşama olayları geri alındı; 10 dakikalık "Geri al" bunu geri getirmez. */
  rolledBack: boolean;
}

/**
 * Aşama sistemde yalnız buradan değişir (Genel plan): UI, API, toplu işlem hepsi bu komutu çağırır.
 * Tek transaction: current_stage + aşama olayları + etkin platform başına outbox satırı birlikte
 * yazılır; biri başarısızsa hiçbiri yazılmaz.
 */
export class ChangeLeadStage {
  constructor(private readonly deps: UseCaseDeps) {}

  async execute(input: ChangeLeadStageInput): Promise<Result<ChangeLeadStageResult, RuleError>> {
    const { uow, clock, ids, platforms, undoWindowMs } = this.deps;

    const outcome = await uow.run(
      async (
        repos,
      ): Promise<Result<ChangeLeadStageResult & { domainEvents: DomainEvent[]; fromStage: StageCode }, RuleError>> => {
        const lead = await repos.leads.findById(input.leadId);
        if (!lead) return err(new NotFoundError("Lead", input.leadId));

        if (!canAct(lead, input.actor)) {
          return err(new RuleError("lead.forbidden", "Bu lead başka bir satışçıya ait.", { leadId: lead.id }));
        }

        // Yönetici geriye (ya da kapanmış lead'den önceki aşamaya) çekebilir; satışçı için kural aynı kalır.
        const backward =
          input.target !== lead.currentStage &&
          (isTerminal(lead.currentStage) || stageIndex(input.target) < stageIndex(lead.currentStage));
        if (input.actor.isAdmin && backward && !input.forwardOnly) {
          const history = await repos.stageEvents.listByLead(lead.id);
          const rollback = planRollback({
            events: history,
            currentStage: lead.currentStage,
            target: input.target,
          });
          if (!rollback.ok) return rollback;
          const allowed = contactedCannotBeNew(
            rollback.value.revertTo,
            await repos.activities.listByLead(lead.id),
            history,
          );
          if (!allowed.ok) return allowed;
          const now = clock.now();
          await repos.stageEvents.markUndone(rollback.value.eventIds, now, input.actor.userId);
          await repos.outbox.skipForEvents(rollback.value.eventIds, "undone");
          // O değişikliklerle açılan, henüz yapılmamış otomatik takipler gider; gerçek temas kayıtları kalır.
          for (const id of rollback.value.changeIds) await repos.activities.removeAutoCreatedByChange(id);
          await repos.leads.updateStage(lead.id, rollback.value.revertTo, now);
          // Açık aşamada "İlgisiz" kalmaz (2026-12-03).
          const reset = statusNeedsLost(lead.customerStatus, rollback.value.revertTo);
          if (reset) await repos.leads.setCustomerStatus(lead.id, null, now);
          await this.deps.actions?.record(
            {
              actor: input.actor,
              action: "stage.changed",
              lead,
              details: { from: lead.currentStage, to: rollback.value.revertTo, rolledBack: true },
            },
            repos,
          );
          return ok({
            lead: {
              ...lead,
              currentStage: rollback.value.revertTo,
              customerStatus: reset ? null : lead.customerStatus,
              updatedAt: now,
            },
            changeId: ids.next(),
            events: [],
            assignedTo: lead.assignedUserId,
            contact: null,
            rolledBack: true,
            fromStage: lead.currentStage,
            domainEvents: rollback.value.changeIds.map((changeId) => ({
              type: "LeadStageChangeUndone" as const,
              leadId: lead.id,
              changeId,
              revertedTo: rollback.value.revertTo,
              actorUserId: input.actor.userId,
              occurredAt: now,
            })),
          });
        }

        const plan = planStageChange({
          currentStage: lead.currentStage,
          target: input.target,
          value: input.value ?? null,
          lostReasonCode: input.lostReasonCode ?? null,
          lostNote: input.lostNote ?? null,
          requireLostNote: input.requireLostNote === true,
          qualificationAnswers: input.qualificationAnswers ?? null,
          qualificationDetails: input.qualificationDetails ?? null,
          requireQualificationDetails: input.requireQualificationDetails === true,
          knownLostReasons: await repos.lostReasons.activeCodes(),
        });
        if (!plan.ok) return plan;

        const now = clock.now();
        // Aşama kapısı: yazmadan önce doğrulanır.
        let stageContact: ValidContact | null = null;
        if (input.requireContact && impliesContact(plan.value.to)) {
          const hasContact = (await repos.activities.listByLead(lead.id)).some((a) => a.doneAt !== null);
          if (!hasContact) {
            const valid = validateStageContact(
              input.contact,
              plan.value.to,
              now,
              this.deps.timeZone ?? DEFAULT_TIME_ZONE,
            );
            if (!valid.ok) return valid;
            stageContact = valid.value;
          }
        }
        // Kaybedildi'den bir yıl sonra dönen lead reklam platformlarına yeniden bildirilmez (2026-12-23): aynı reklam
        // tıklaması için ikinci "İletişim kuruldu" / "Nitelikli" sinyali olurdu.
        const silent =
          lead.isTest ||
          input.noPlatformEvents === true ||
          lostReturnOf(await repos.stageEvents.listByLead(lead.id)) !== null;
        const changeId = ids.next();
        let sequence = await repos.stageEvents.nextSequence(lead.id);
        const events: StageEvent[] = [];
        const notBefore = new Date(now.getTime() + undoWindowMs);
        for (const draft of plan.value.events) {
          const event: StageEvent = {
            id: ids.next(),
            leadId: lead.id,
            changeId,
            stageCode: draft.stageCode,
            occurredAt: now,
            sequence: sequence++,
            actorUserId: input.actor.userId,
            origin: draft.origin,
            value: draft.value,
            lostReasonCode: draft.lostReasonCode,
            lostNote: draft.lostNote,
            qualificationAnswers: draft.qualificationAnswers,
            qualificationDetails: draft.qualificationDetails,
            undoneAt: null,
          };
          await repos.stageEvents.insert(event);
          if (!silent) {
            for (const provider of platforms.enabledProviders())
              await repos.outbox.enqueue(event.id, provider, notBefore);
          }
          events.push(event);
        }
        await repos.leads.updateStage(lead.id, plan.value.to, now);

        // Aşama kapısının teması: aynı changeId ile (geri al onu da siler).
        let contact: Activity | null = null;
        if (stageContact) {
          contact = {
            id: ids.next(),
            leadId: lead.id,
            type: stageContact.type,
            subject: DEFAULT_SUBJECTS[stageContact.type],
            dueAt: stageContact.occurredAt,
            doneAt: stageContact.occurredAt,
            notes: "",
            autoCreated: false,
            createdByChangeId: changeId,
            createdByUserId: input.actor.userId,
            legacyId: null,
            ...NO_CONTACT_FIELDS,
            outcome: stageContact.outcome,
            doneByUserId: input.actor.userId,
            createdAt: now,
            updatedAt: now,
          };
          await repos.activities.insert(contact);
        }

        const domainEvents: DomainEvent[] = [
          {
            type: "LeadStageChanged",
            leadId: lead.id,
            changeId,
            from: plan.value.from,
            to: plan.value.to,
            actorUserId: input.actor.userId,
            occurredAt: now,
          },
        ];
        let assignedTo = lead.assignedUserId;
        if (lead.assignedUserId === null && !input.actor.isAdmin) {
          assignedTo = input.actor.userId;
          await repos.leads.updateAssignee(lead.id, assignedTo, now);
          domainEvents.push({
            type: "LeadAssigned",
            leadId: lead.id,
            from: null,
            to: assignedTo,
            actorUserId: input.actor.userId,
            occurredAt: now,
          });
        }
        await this.deps.actions?.record(
          {
            actor: input.actor,
            action: "stage.changed",
            lead,
            details: {
              from: plan.value.from,
              to: plan.value.to,
              ...(input.batchId ? { ...bulkDetails(input.batchId), changeId, owner: lead.assignedUserId } : {}),
            },
          },
          repos,
        );
        return ok({
          lead: { ...lead, currentStage: plan.value.to, assignedUserId: assignedTo, updatedAt: now },
          changeId,
          events,
          assignedTo,
          contact,
          rolledBack: false,
          fromStage: plan.value.from,
          domainEvents,
        });
      },
    );

    if (!outcome.ok) return outcome;
    await this.deps.events.publish(outcome.value.domainEvents);
    this.deps.logger.info("aşama değişti", {
      leadId: outcome.value.lead.id,
      changeId: outcome.value.changeId,
      to: outcome.value.lead.currentStage,
      events: outcome.value.events.length,
      actorUserId: input.actor.userId,
    });
    const { domainEvents: _d, fromStage: _f, ...result } = outcome.value;
    return ok(result);
  }
}
