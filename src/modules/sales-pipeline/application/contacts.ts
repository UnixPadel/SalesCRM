import { NotFoundError, RuleError, err, ok, type Result } from "../../shared/kernel";
import {
  ACTIVITY_OUTCOMES,
  CONTACT_CHANNELS,
  CONTACT_RULES,
  DEFAULT_SUBJECTS,
  DEFAULT_TIME_ZONE,
  NO_CONTACT_FIELDS,
  NO_NEXT_TARGETS,
  aggregateContacts,
  allowedTransitions,
  isCustomerStatus,
  isReply,
  replyChainCovers,
  isOpenActivity,
  isTerminal,
  pickCompletable,
  stageForStatus,
  stageIndex,
  stageLine,
  statusNeedsLost,
  suggestNext,
  contactRecordMissing,
  summarizeContacts,
  tasksAfterReturn,
  validateActivity,
  validateContact,
  type Activity,
  type ActivityOutcome,
  type ActivityType,
  type ContactLog,
  type DomainEvent,
  type Lead,
  type StageCode,
  type StageLineMode,
} from "../domain";
import { ADMIN_ONLY, requireAdmin } from "./permissions";
import type { RecordActionInput } from "./actionLog";
import type { Actor, UseCaseDeps } from "./types";
import type { ChangeLeadStage } from "./changeLeadStage";
import type { UndoStageChange } from "./undoStageChange";
import { loadActionableLead } from "./visibility";

/**
 * "Temas kaydet" (Faz 7g, iş emri §4.1): Excel'de 3–4 yere elle yazılan olgu (✔, Evet + tarih, TEMAS GEÇMİŞİ satırı,
 * sonraki takip) tek kayıttır. Aşama yalnız `ChangeLeadStage` ile değişir; temas yazımı hata verirse aşama telafi
 * edilir (tek istekte ya ikisi birden kalır ya hiçbiri). Log'a yalnız kimlikler yazılır.
 */

export interface LogContactInput {
  leadId: string;
  actor: Actor;
  /** Tamamlanacak plan (bu lead'in açık aktivitesi); yoksa yeni tamamlanmış satır açılır. */
  activityId?: string | null | undefined;
  type: unknown;
  outcome: unknown;
  customerReplied?: boolean | undefined;
  /** Verilmezse şimdi. */
  occurredAt?: Date | null | undefined;
  note?: string | null | undefined;
  next?: { type: unknown; dueAt: Date | null; subject?: string | null; notes?: string | null } | null | undefined;
  /** Çubuktaki "Evet, kaydet" / "Açmadı, kaydet": plan ve takip sunucu varsayılanıyla; durum ve aşama yok sayılır. */
  quick?: boolean | undefined;
  /** undefined = dokunma; null = "Durum girilmedi". */
  customerStatus?: unknown;
  stage?:
    | {
        target: StageCode;
        value?: { amount: number; currency: string } | null;
        lostReasonCode?: string | null;
        lostNote?: string | null;
      }
    | null
    | undefined;
}

export interface LogContactResult {
  logId: string;
  activity: Activity;
  next: Activity | null;
  stage: { changeId: string } | null;
  assignedTo: string | null;
  undoUntil: Date;
  lead: Lead;
}

export interface ContactFormDefaults {
  next: { type: ActivityType; dueAt: Date; subject: string } | null;
  stage: { target: StageCode; mode: StageLineMode } | null;
}

/** Diyaloğun ihtiyaç duyduğu her şey: arayüz kural yazmaz, varsayılanları buradan okur [M-B1]. */
export interface ContactForm {
  lead: Lead;
  openActivities: Activity[];
  completableId: string | null;
  /** Kanal önceden seçiliyken (liste hücresi, bağlantı) tamamlanacak plan; kanal başına ayrı seçilir. */
  completableByType: Partial<Record<ActivityType, string | null>>;
  channels: ActivityType[];
  defaultType: ActivityType;
  defaults: Partial<Record<ActivityType, Record<ActivityOutcome, ContactFormDefaults>>>;
  canSetStatus: boolean;
  assignsOnSave: boolean;
  /** Müşteri henüz dönüş vermedi: sonraki adımı dönüş zinciri hatırlatır (`replyChainCovers`). */
  replyChain: boolean;
  /** "Aşama" satırının ileri sütunları (`allowedTransitions`); kapanmış lead'de boş. */
  stageOptions: StageCode[];
  now: Date;
  timeZone: string;
}

const NEXT_PAST_TOLERANCE_MS = CONTACT_RULES.futureToleranceMinutes * 60_000;

/**
 * Temas kaydında seçilebilir aşamalar (2026-12-21): pencerede "Aşama" satırı panodaki sütunları gösterir, kullanıcı
 * izinli her ileri aşamayı seçebilir (sonuç yalnız önerir). Sınırlar:
 *   - "Olumsuz" sonucu ve "İlgisiz" durumu (`statusLost`) Kaybedildi'dir; başka hedef seçilemez.
 *   - Sonucun sabit satırı tabandır (Teklif gönderildi → Sıcak lead, Dönüş alındı → Üzerinde çalışılıyor): daha
 *     gerideki açık aşama seçilemez; daha ilerisi ve Kaybedildi seçilir.
 *   - Yeni lead her temasla en az İletişim kuruldu olur.
 */
export function contactStageTargets(outcome: ActivityOutcome, current: StageCode, statusLost = false): StageCode[] {
  const forward = allowedTransitions(current);
  const line = stageLine({ outcome, current });
  const fixed = line?.mode === "fixed" ? line.target : null;
  if (statusLost || fixed === "LOST") return forward.filter((t) => t === "LOST");
  const floor = fixed ?? (current === "NEW" ? "CONTACTED" : null);
  return floor ? forward.filter((t) => stageIndex(t) >= stageIndex(floor)) : [...forward];
}

const badStatus = (v: unknown) =>
  new RuleError("lead.customer_status", "Müşteri durumu listede yok.", { customerStatus: v });

export class LogContact {
  constructor(
    private readonly deps: UseCaseDeps,
    private readonly stages: { change: ChangeLeadStage; undo: UndoStageChange },
  ) {}

  async execute(input: LogContactInput): Promise<Result<LogContactResult, RuleError>> {
    const { uow, clock, ids, undoWindowMs } = this.deps;
    const tz = this.deps.timeZone ?? DEFAULT_TIME_ZONE;
    const now = clock.now();

    // 1–3. Okuma ve doğrulama: hiçbir şey yazılmadan.
    const checked = await uow.run(async (repos) => {
      const lead = await loadActionableLead(repos, input.leadId, input.actor);
      if (!lead.ok) return lead;
      const all = await repos.activities.listByLead(lead.value.id);
      const open = all.filter(isOpenActivity);
      const replied = all.some((a) => a.doneAt !== null && isReply(a.outcome, a.customerReplied));
      // Kaybedildi'den dönen lead'in eski işi elle seçilip tamamlanabilir ama "sonraki adım" sayılmaz.
      const current = tasksAfterReturn(open, await repos.stageEvents.listByLead(lead.value.id));
      return ok({ lead: lead.value, open, current, replied });
    });
    if (!checked.ok) return checked;
    const { lead, open, current, replied } = checked.value;

    const quick = input.quick === true;
    let activityId = input.activityId ?? null;
    if (quick && activityId === null && typeof input.type === "string") {
      activityId = pickCompletable(current, input.type as ActivityType, now, tz)?.id ?? null;
    }
    const completing = activityId === null ? null : (open.find((a) => a.id === activityId) ?? null);
    if (activityId !== null && !completing) {
      return err(
        new RuleError("contact.activity_not_open", "Tamamlanacak iş bu lead'in açık işi değil.", { activityId }),
      );
    }

    const contact = validateContact({
      type: input.type,
      outcome: input.outcome,
      customerReplied: input.customerReplied === true,
      occurredAt: input.occurredAt ?? now,
      now,
      note: input.note ?? "",
      completingType: completing?.type ?? null,
      timeZone: tz,
    });
    if (!contact.ok) return contact;
    const c = contact.value;

    let statusAfter = lead.customerStatus;
    if (!quick && input.customerStatus !== undefined) {
      if (input.customerStatus !== null && !isCustomerStatus(input.customerStatus)) {
        return err(badStatus(input.customerStatus));
      }
      statusAfter = input.customerStatus;
    }

    let stage = quick ? null : (input.stage ?? null);
    // "Aynı kalsın": pencere lead'in bulunduğu aşamayı gönderir; aşama istenmemiş sayılır.
    if (stage?.target === lead.currentStage) stage = null;
    const line = stageLine({ outcome: c.outcome, current: lead.currentStage });
    // İstemci aşama göndermese de (hızlı kayıt dahil): Yeni lead'e kaydedilen her temas aşamayı taşır (2026-12-01);
    // "Olumsuz" Kaybedildi'dir, neden ve not yoksa hiçbir şey yazılmaz (2026-12-03).
    if (!stage && line?.mode === "fixed" && line.target !== "PROPOSAL") stage = { target: line.target };
    if (!stage && lead.currentStage === "NEW" && line?.mode !== "fixed") stage = { target: "CONTACTED" };
    // Müşteri durumu → pano (2026-12-01): pencerede seçilen olumlu durum lead'i Üzerinde çalışılıyor'a taşır; sonuç
    // daha ileri bir aşama istiyorsa (Teklif, Kazanıldı, Kaybedildi) o kalır. "İlgisiz" (2026-12-03) her hedefin önüne
    // geçer: lead Kaybedildi olur; neden ve not yoksa hiçbir şey yazılmaz.
    const byStatus = statusAfter !== lead.customerStatus ? stageForStatus(statusAfter, lead.currentStage) : null;
    if (byStatus === "LOST") {
      if (stage?.target !== "LOST") stage = { target: "LOST" };
    } else if (
      byStatus &&
      !quick &&
      (!stage || (!isTerminal(stage.target) && stageIndex(stage.target) < stageIndex(byStatus)))
    ) {
      stage = { target: byStatus };
    }
    if (stage) {
      if (!contactStageTargets(c.outcome, lead.currentStage, byStatus === "LOST").includes(stage.target)) {
        return err(
          new RuleError("contact.stage_not_allowed", "Bu sonuçla bu aşamaya geçilemez.", {
            target: stage.target,
            outcome: c.outcome,
          }),
        );
      }
    } else if (line?.mode === "fixed") {
      return err(
        new RuleError("contact.proposal_stage_required", "Teklif gönderildiyse aşama 'Teklif' olmalı.", {
          target: line.target,
        }),
      );
    }

    let nextDraft: { type: ActivityType; dueAt: Date; subject: string; notes: string } | null = null;
    if (quick) {
      const s = suggestNext({
        outcome: c.outcome,
        type: c.type,
        now,
        current: lead.currentStage,
        stageTarget: null,
        timeZone: tz,
      });
      nextDraft = s ? { ...s, notes: "" } : null;
    } else if (input.next) {
      if (stage && NO_NEXT_TARGETS.includes(stage.target)) {
        return err(
          new RuleError("contact.next_with_stage", "Bu aşamada sonraki takip ayrıca planlanmaz.", {
            target: stage.target,
          }),
        );
      }
      const d = validateActivity(input.next);
      if (!d.ok) return d;
      if (d.value.dueAt.getTime() < now.getTime() - NEXT_PAST_TOLERANCE_MS) {
        return err(new RuleError("contact.next_past", "Sonraki takip geçmiş bir zamana planlanamaz.", {}));
      }
      nextDraft = d.value;
    }

    // Sonraki adım kuralı (lead temizliği, 2026-12-15): açık kalan lead'in tarihli bir sonraki işi olmalı. Kazanılan
    // ve kaybedilen lead'de iş gerekmez. Müşteri henüz dönüş vermediyse sonraki adımı dönüş zinciri hatırlatır; bu
    // kayıt dönüşse zincir durur ve iş istenir. Yönetici muaftır (2026-12-11). Hızlı kayıt sunucu varsayılanıyla takip
    // açar; açmıyorsa kural uygulanmaz, lead "Sonraki adımı yok" grubunda görünür.
    if (this.deps.policy?.requireNextStep === true && !input.actor.isAdmin && !quick && nextDraft === null) {
      const finalStage = stage?.target ?? lead.currentStage;
      const keepsOpen = !isTerminal(finalStage) && !(stage && NO_NEXT_TARGETS.includes(stage.target));
      const remaining = current.filter((a) => a.id !== completing?.id).length;
      const chained = replyChainCovers(lead, replied || isReply(c.outcome, c.customerReplied));
      if (keepsOpen && remaining === 0 && !chained) {
        return err(
          new RuleError(
            "contact.next_required",
            "Lead açık kalacaksa bir sonraki adımı ve tarihini girin. Müşteri ilgilenmiyorsa “Kaybedildi” seçin.",
            {},
          ),
        );
      }
    }

    // 4. Aşama: kendi işlemiyle, mevcut bütün kurallar ve platform olaylarıyla.
    let changeId: string | null = null;
    if (stage) {
      const changed = await this.stages.change.execute({
        leadId: lead.id,
        target: stage.target,
        actor: input.actor,
        value: stage.value ?? null,
        lostReasonCode: stage.lostReasonCode ?? null,
        lostNote: stage.lostNote ?? null,
        // "Temas kaydet" arayüz isteğidir: Kaybedildi açıklaması satışçıya zorunlu (A4); yönetici muaf (2026-12-11).
        requireLostNote: !input.actor.isAdmin,
      });
      if (!changed.ok) return changed;
      changeId = changed.value.changeId;
    }

    // 5. Temas, plan, takip, durum ve atama tek işlemde.
    const compensate = async () => {
      if (changeId === null) return;
      const undone = await this.stages.undo.execute({
        leadId: lead.id,
        actor: input.actor,
        changeId,
        compensates: true,
      });
      if (!undone.ok) {
        this.deps.logger.warn("temas telafisi: aşama geri alınamadı", { leadId: lead.id, code: undone.error.code });
      }
    };
    let written: Result<LogContactResult & { domainEvents: DomainEvent[] }, RuleError>;
    try {
      written = await uow.run(async (repos) => {
        const fresh = await repos.leads.findById(lead.id);
        if (!fresh) return err(new NotFoundError("Lead", lead.id));
        let planned: Activity | null = null;
        if (completing) {
          const a = await repos.activities.findById(completing.id);
          if (!a || a.doneAt !== null) {
            return err(
              new RuleError("contact.activity_not_open", "Tamamlanacak iş bu lead'in açık işi değil.", {
                activityId: completing.id,
              }),
            );
          }
          planned = a;
        }
        const assigns = fresh.assignedUserId === null && !input.actor.isAdmin;
        const logId = ids.next();
        const log: ContactLog = {
          id: logId,
          leadId: lead.id,
          actorUserId: input.actor.userId,
          createdAt: now,
          completedActivityId: planned?.id ?? null,
          prevType: planned?.type ?? null,
          prevSubject: planned?.subject ?? null,
          statusChanged: statusAfter !== fresh.customerStatus,
          statusBefore: fresh.customerStatus,
          statusAfter,
          stageChangeId: changeId,
          assignedOnLog: assigns,
        };
        await repos.contactLogs.insert(log);

        let activity: Activity;
        if (planned) {
          const completion = {
            doneAt: c.occurredAt,
            type: c.type,
            outcome: c.outcome,
            customerReplied: c.customerReplied,
            resultNote: c.note,
            doneByUserId: input.actor.userId,
            logId,
            dateEstimated: false,
          };
          await repos.activities.complete(planned.id, completion, now);
          activity = { ...planned, ...completion, updatedAt: now };
        } else {
          activity = {
            id: ids.next(),
            leadId: lead.id,
            type: c.type,
            subject: DEFAULT_SUBJECTS[c.type],
            dueAt: c.occurredAt,
            doneAt: c.occurredAt,
            notes: "",
            autoCreated: false,
            createdByChangeId: null,
            createdByUserId: input.actor.userId,
            legacyId: null,
            ...NO_CONTACT_FIELDS,
            outcome: c.outcome,
            customerReplied: c.customerReplied,
            resultNote: c.note,
            doneByUserId: input.actor.userId,
            logId,
            createdAt: now,
            updatedAt: now,
          };
          await repos.activities.insert(activity);
        }

        let next: Activity | null = null;
        if (nextDraft) {
          next = {
            id: ids.next(),
            leadId: lead.id,
            ...nextDraft,
            doneAt: null,
            autoCreated: false,
            createdByChangeId: null,
            createdByUserId: input.actor.userId,
            legacyId: null,
            ...NO_CONTACT_FIELDS,
            nextOfLogId: logId,
            createdAt: now,
            updatedAt: now,
          };
          await repos.activities.insert(next);
        }

        if (log.statusChanged) await repos.leads.setCustomerStatus(lead.id, statusAfter, now);
        const domainEvents: DomainEvent[] = [];
        let assignedTo = fresh.assignedUserId;
        if (assigns) {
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
            action: "contact.logged",
            lead: { id: fresh.id, fullName: fresh.fullName },
            details: { type: activity.type, outcome: activity.outcome },
          },
          repos,
        );
        return ok({
          logId,
          activity,
          next,
          stage: changeId === null ? null : { changeId },
          assignedTo,
          undoUntil: new Date(now.getTime() + undoWindowMs),
          lead: { ...fresh, customerStatus: statusAfter, assignedUserId: assignedTo, updatedAt: now },
          domainEvents,
        });
      });
    } catch (e) {
      await compensate();
      throw e;
    }
    if (!written.ok) {
      await compensate();
      return written;
    }
    const { domainEvents, ...result } = written.value;
    if (domainEvents.length) await this.deps.events.publish(domainEvents);
    this.deps.logger.info("temas kaydedildi", {
      leadId: lead.id,
      logId: result.logId,
      activityId: result.activity.id,
      type: result.activity.type,
      outcome: result.activity.outcome,
      stageChangeId: changeId,
      actorUserId: input.actor.userId,
    });
    return ok(result);
  }
}

export interface UndoLogContactInput {
  logId: string;
  actor: Actor;
}

/**
 * Temas kaydını geri al: satışçı kendi kaydını 10 dakika içinde, yönetici her zaman. Aşama yalnız hâlâ son değişiklikse
 * ve süresi dolmamışsa geri döner (`stageUndone`); temas her durumda geri alınır. Atama geri alınmaz.
 */
export class UndoLogContact {
  constructor(
    private readonly deps: UseCaseDeps,
    private readonly undoStage: UndoStageChange,
  ) {}

  async execute(input: UndoLogContactInput): Promise<Result<{ undone: true; stageUndone: boolean }, RuleError>> {
    const { uow, clock, undoWindowMs } = this.deps;
    const now = clock.now();
    const found = await uow.run(async (repos) => {
      const log = await repos.contactLogs.findById(input.logId);
      if (!log) return err(new NotFoundError("ContactLog", input.logId));
      return ok(log);
    });
    if (!found.ok) return found;
    const log = found.value;
    if (!input.actor.isAdmin) {
      if (log.actorUserId !== input.actor.userId) {
        return err(new RuleError(ADMIN_ONLY, "Başkasının temas kaydını yalnız yönetici geri alabilir.", {}));
      }
      if (log.createdAt.getTime() + undoWindowMs < now.getTime()) {
        return err(
          new RuleError("contact.undo_expired", "Geri alma süresi doldu.", {
            windowMinutes: Math.round(undoWindowMs / 60_000),
          }),
        );
      }
    }

    const stageUndone = await revertContactLog(this.deps, this.undoStage, log, input.actor, now, {
      action: "contact.undone",
    });
    this.deps.logger.info("temas kaydı geri alındı", {
      leadId: log.leadId,
      logId: log.id,
      stageUndone,
      actorUserId: input.actor.userId,
    });
    return ok({ undone: true, stageUndone });
  }
}

/**
 * Temas kaydını hiç girilmemiş gibi geri çevirir (geri alma ve yönetici silmesi ortak): eklediği satırlar ve açık
 * sonraki takibi silinir, tamamladığı plan eski tür ve konusuyla yeniden açılır, değiştirdiği müşteri durumu (hâlâ
 * aynıysa) geri yazılır. Aşama yalnız hâlâ son değişiklikse ve süresi dolmamışsa geri döner; dönüp dönmediği döner.
 */
async function revertContactLog(
  deps: UseCaseDeps,
  undoStage: UndoStageChange,
  log: ContactLog,
  actor: Actor,
  now: Date,
  /** İşlem günlüğü satırı; geri çevirmeyle aynı transaction'da yazılır. */
  entry: Pick<RecordActionInput, "action" | "details">,
): Promise<boolean> {
  let stageUndone = false;
  if (log.stageChangeId) {
    const undone = await undoStage.execute({
      leadId: log.leadId,
      actor,
      changeId: log.stageChangeId,
      removedLogId: log.id,
    });
    stageUndone = undone.ok;
  }
  await deps.uow.run(async (repos) => {
    await repos.activities.removeCreatedByLog(log.id, log.completedActivityId);
    await repos.activities.removeOpenNextOfLog(log.id);
    if (log.completedActivityId) {
      const planned = await repos.activities.findById(log.completedActivityId);
      if (planned) {
        await repos.activities.reopen(
          planned.id,
          { type: log.prevType ?? planned.type, subject: log.prevSubject ?? planned.subject },
          now,
        );
      }
    }
    if (log.statusChanged) {
      const lead = await repos.leads.findById(log.leadId);
      // Aşama geri dönerken "İlgisiz" boşaltıldıysa durum yine bu kaydın durumudur.
      const own =
        lead &&
        (lead.customerStatus === log.statusAfter ||
          (stageUndone && lead.customerStatus === null && statusNeedsLost(log.statusAfter, lead.currentStage)));
      if (lead && own) {
        const status = statusNeedsLost(log.statusBefore, lead.currentStage) ? null : log.statusBefore;
        await repos.leads.setCustomerStatus(lead.id, status, now);
      }
    }
    await repos.contactLogs.remove(log.id);
    await deps.actions?.record({ actor, lead: { id: log.leadId }, ...entry }, repos);
  });
  return stageUndone;
}

/** Temas kaydı silme nedeninin alt sınırı (lead silmeyle aynı). */
export const CONTACT_DELETE_REASON_MIN = 3;

export interface DeleteContactLogInput {
  logId: string;
  actor: Actor;
  reason: unknown;
}

/**
 * Yönetici temas kaydını siler (2026-11-25): süre sınırı yok, neden zorunlu. Etkisi geri almayla aynıdır
 * (`revertContactLog`); fark, işlem günlüğüne `contact.deleted` ve nedenin yazılmasıdır. Aşama sonradan değiştiyse
 * ya da süresi geçtiyse aşama yerinde kalır (`stageKept: true`); yönetici gerekirse "Aşamayı geri çek"i kullanır.
 */
export class DeleteContactLog {
  constructor(
    private readonly deps: UseCaseDeps,
    private readonly undoStage: UndoStageChange,
  ) {}

  async execute(
    input: DeleteContactLogInput,
  ): Promise<Result<{ deleted: true; stageUndone: boolean; stageKept: boolean }, RuleError>> {
    const allowed = requireAdmin(input.actor, "contact_delete");
    if (!allowed.ok) return allowed;
    const reason = String(input.reason ?? "")
      .trim()
      .slice(0, 500);
    if (reason.length < CONTACT_DELETE_REASON_MIN) {
      return err(new RuleError("contact.delete_reason", "Silme nedeni yazılmalı.", { min: CONTACT_DELETE_REASON_MIN }));
    }
    const found = await this.deps.uow.run(async (repos) => {
      const log = await repos.contactLogs.findById(input.logId);
      if (!log) return err(new NotFoundError("ContactLog", input.logId));
      const row = (await repos.activities.listByLead(log.leadId)).find((a) => a.logId === log.id && a.doneAt !== null);
      return ok({ log, row: row ?? null });
    });
    if (!found.ok) return found;
    const { log, row } = found.value;
    const now = this.deps.clock.now();
    const stageUndone = await revertContactLog(this.deps, this.undoStage, log, input.actor, now, {
      action: "contact.deleted",
      details: { reason, ...(row ? { type: row.type, outcome: row.outcome } : {}) },
    });
    this.deps.logger.info("temas kaydı silindi", {
      leadId: log.leadId,
      logId: log.id,
      stageUndone,
      actorUserId: input.actor.userId,
    });
    return ok({ deleted: true, stageUndone, stageKept: log.stageChangeId !== null && !stageUndone });
  }
}

/** Diyalog verisi (sorgu): açık işler, tamamlanacak plan, (tür × sonuç) varsayılanları, izinler. */
export class ContactFormQuery {
  constructor(private readonly deps: UseCaseDeps) {}

  async get(leadId: string, actor: Actor): Promise<Result<ContactForm, RuleError>> {
    const tz = this.deps.timeZone ?? DEFAULT_TIME_ZONE;
    const now = this.deps.clock.now();
    return this.deps.uow.run(async (repos): Promise<Result<ContactForm, RuleError>> => {
      const loaded = await loadActionableLead(repos, leadId, actor);
      if (!loaded.ok) return loaded;
      const lead = loaded.value;
      const all = await repos.activities.listByLead(lead.id);
      const open = [...tasksAfterReturn(all.filter(isOpenActivity), await repos.stageEvents.listByLead(lead.id))].sort(
        (a, b) => a.dueAt.getTime() - b.dueAt.getTime(),
      );
      const summary = summarizeContacts(aggregateContacts(all), contactRecordMissing(lead));
      const lastChannel =
        summary.lastType && (CONTACT_CHANNELS as readonly string[]).includes(summary.lastType)
          ? summary.lastType
          : null;
      const completable = pickCompletable(open, lastChannel ?? "call", now, tz);
      const defaultType: ActivityType = completable?.type ?? lastChannel ?? "call";
      const channels: ActivityType[] = [...CONTACT_CHANNELS];
      for (const a of open) {
        if ((a.type === "proposal_sent" || a.type === "site_visit") && !channels.includes(a.type))
          channels.push(a.type);
      }
      // Beş kanalda vadesi gelen plan (önce aynı tür); "Teklif gönderimi"/"Saha ziyareti" yalnız kendi planıyla kanal olur.
      const completableByType: ContactForm["completableByType"] = {};
      for (const type of channels) {
        const plan = (CONTACT_CHANNELS as readonly string[]).includes(type)
          ? pickCompletable(open, type, now, tz)
          : open.find((a) => a.type === type);
        completableByType[type] = plan?.id ?? null;
      }
      const defaults: ContactForm["defaults"] = {};
      for (const type of channels) {
        const perOutcome = {} as Record<ActivityOutcome, ContactFormDefaults>;
        for (const outcome of ACTIVITY_OUTCOMES) {
          const line = stageLine({ outcome, current: lead.currentStage });
          const repliedDefault = (CONTACT_RULES.repliedDefaultTypes as readonly string[]).includes(type);
          const preselected =
            line !== null &&
            (line.mode === "fixed" ||
              line.mode === "checked" ||
              (line.mode === "checked_if_replied" && repliedDefault));
          perOutcome[outcome] = {
            stage: line,
            next: suggestNext({
              outcome,
              type,
              now,
              current: lead.currentStage,
              stageTarget: preselected ? line.target : null,
              timeZone: tz,
            }),
          };
        }
        defaults[type] = perOutcome;
      }
      return ok({
        lead,
        openActivities: open,
        completableId: completable?.id ?? null,
        completableByType,
        channels,
        defaultType,
        defaults,
        canSetStatus: true,
        assignsOnSave: lead.assignedUserId === null && !actor.isAdmin,
        replyChain: replyChainCovers(lead, summary.replied),
        stageOptions: [...allowedTransitions(lead.currentStage)],
        now,
        timeZone: tz,
      });
    });
  }
}
