/**
 * Satışçı tatili (2026-12-10). Satışçı kendini tatile alır (belirli bir güne kadar ya da kapatana kadar); yönetici
 * başkasını da alabilir ve bitirebilir. Tatildeyken:
 *   - bölge kuralıyla ona gidecek yeni lead ortak havuza düşer (`chooseAssignee`), bütün aktif satışçılar haber alır
 *     ve ilk üstlenen sahibi olur (`AssignLead`, koşullu güncelleme);
 *   - istenirse açık lead'leri tatil başlarken havuza bırakılır (geri dönmez); ekip tek özet bildirim alır;
 *   - hatırlatmaları (iş vadesi, takip zinciri) aynen sürer; girişi açıktır (şirket kullanıcı tablosuna dokunulmaz).
 * Süre okuma anında hesaplanır (bitiş günü geçince kişi hemen tatilde sayılmaz); `expire` süresi dolan kayıtları
 * temizler, günlüğe yazar ve kişiye "tatilin bitti" der.
 */
import { RuleError, err, ok, type Result } from "../../shared/kernel";
import {
  calendarDay,
  isTerminal,
  isVacationActive,
  parseVacationEnd,
  type DomainEvent,
  type Repositories,
  type Vacation,
} from "../domain";
import type { Actor, UseCaseDeps } from "./types";

export interface VacationStatus {
  userId: string;
  active: boolean;
  /** Son gün (dahil); null = kapatılana kadar (ya da tatil yok). */
  endsOn: string | null;
  startedAt: Date | null;
  setBy: string | null;
  /** Kişinin açık (kapanmamış, test dışı) lead sayısı: "açık lead'lerimi havuza bırak" kutusu için. */
  openLeadCount: number;
}

export interface StartVacationInput {
  actor: Actor;
  /** Verilmezse kendisi. Başkası için yalnız yönetici. */
  userId?: string | undefined;
  /** YYYY-MM-DD ya da null / boş (kapatana kadar). */
  endsOn: unknown;
  /** Açık lead'leri ortak havuza bırak (yalnız tatil başlarken ya da sürerken; geri dönmez). */
  releaseOpenLeads?: boolean | undefined;
}

export interface StartVacationResult {
  status: VacationStatus;
  /** Havuza bırakılan lead sayısı. */
  released: number;
}

const forbidden = () =>
  new RuleError("vacation.forbidden", "Başka bir kişinin tatilini yalnız yönetici değiştirebilir.", {});

export class Vacations {
  constructor(private readonly deps: UseCaseDeps) {}

  private today(): string {
    return calendarDay(this.deps.clock.now(), this.deps.timeZone);
  }

  /** Kendisi ya da yönetici; başkası için hedef aktif satış kullanıcısı olmalı (dizin okunabiliyorsa). */
  private async target(actor: Actor, userId: string | undefined): Promise<Result<string, RuleError>> {
    const id = (userId ?? "").trim() || actor.userId;
    if (id === actor.userId) return ok(id);
    if (!actor.isAdmin) return err(forbidden());
    const active = (await this.deps.team?.activeSalesUserIds()) ?? null;
    if (active && !active.includes(id)) {
      return err(
        new RuleError("vacation.not_sales", "Yalnız aktif satış kullanıcısı tatile alınabilir.", { userId: id }),
      );
    }
    return ok(id);
  }

  private async openLeadIds(repos: Repositories, userId: string): Promise<string[]> {
    const leads = await repos.leads.list({ owner: userId, includeTest: false });
    return leads.filter((l) => !isTerminal(l.currentStage)).map((l) => l.id);
  }

  private statusOf(userId: string, v: Vacation | undefined, openLeadCount: number, today: string): VacationStatus {
    const active = v !== undefined && isVacationActive(v, today);
    return {
      userId,
      active,
      endsOn: active ? v.endsOn : null,
      startedAt: active ? v.startedAt : null,
      setBy: active ? v.setBy : null,
      openLeadCount,
    };
  }

  async status(actor: Actor, userId?: string): Promise<Result<VacationStatus, RuleError>> {
    const target = await this.target(actor, userId);
    if (!target.ok) return target;
    const today = this.today();
    return ok(
      await this.deps.uow.run(async (repos) =>
        this.statusOf(
          target.value,
          await repos.vacations.get(target.value),
          (await this.openLeadIds(repos, target.value)).length,
          today,
        ),
      ),
    );
  }

  /** Bugün tatilde olanlar (bitiş gününe göre sıralı); "tatilde" etiketi için herkese açık (kişisel veri yok). */
  async active(): Promise<Vacation[]> {
    const today = this.today();
    const all = await this.deps.uow.run((repos) => repos.vacations.list());
    return all.filter((v) => isVacationActive(v, today));
  }

  /** Tatili başlatır ya da sürerken bitiş gününü değiştirir. */
  async start(input: StartVacationInput): Promise<Result<StartVacationResult, RuleError>> {
    const target = await this.target(input.actor, input.userId);
    if (!target.ok) return target;
    const today = this.today();
    const endsOn = parseVacationEnd(input.endsOn, today);
    if (!endsOn.ok) return endsOn;
    const userId = target.value;
    const now = this.deps.clock.now();

    const outcome = await this.deps.uow.run(async (repos) => {
      const existing = await repos.vacations.get(userId);
      const running = existing !== undefined && isVacationActive(existing, today);
      await repos.vacations.upsert({
        userId,
        endsOn: endsOn.value,
        startedAt: running ? existing.startedAt : now,
        setBy: input.actor.userId,
        updatedAt: now,
      });
      const released = input.releaseOpenLeads ? await this.openLeadIds(repos, userId) : [];
      for (const leadId of released) {
        await repos.leads.updateAssignee(leadId, null, now);
        await this.deps.actions?.record(
          { actor: input.actor, action: "lead.assigned", lead: { id: leadId }, details: { from: userId, to: null } },
          repos,
        );
      }
      await this.deps.actions?.record(
        {
          actor: input.actor,
          action: running ? "vacation.updated" : "vacation.started",
          target: { type: "user", id: userId, label: userId },
          details: { userId, endsOn: endsOn.value, released: released.length },
        },
        repos,
      );
      const vacation = await repos.vacations.get(userId);
      const openLeadCount = (await this.openLeadIds(repos, userId)).length;
      return { running, released, status: this.statusOf(userId, vacation, openLeadCount, today) };
    });

    this.deps.logger.info(outcome.running ? "tatil güncellendi" : "tatil başladı", {
      userId,
      endsOn: endsOn.value,
      released: outcome.released.length,
      actorUserId: input.actor.userId,
    });
    if (outcome.released.length) {
      const events: DomainEvent[] = outcome.released.map((leadId) => ({
        type: "LeadAssigned",
        leadId,
        from: userId,
        to: null,
        actorUserId: input.actor.userId,
        occurredAt: now,
      }));
      await this.deps.events.publish(events);
      await this.deps.poolAlerts
        ?.leadsReleased({ forUserId: userId, leadIds: outcome.released, actorUserId: input.actor.userId })
        .catch((error: unknown) => this.deps.logger.warn("havuz uyarısı gönderilemedi", { userId, error }));
    }
    return ok({ status: outcome.status, released: outcome.released.length });
  }

  /** Tatili bitirir; tatil yoksa da başarılı (aynı düğmeye iki kez basmak hata değildir). */
  async end(input: { actor: Actor; userId?: string | undefined }): Promise<Result<VacationStatus, RuleError>> {
    const target = await this.target(input.actor, input.userId);
    if (!target.ok) return target;
    const userId = target.value;
    const today = this.today();
    const status = await this.deps.uow.run(async (repos) => {
      const existing = await repos.vacations.get(userId);
      if (existing && (await repos.vacations.remove(userId))) {
        await this.deps.actions?.record(
          {
            actor: input.actor,
            action: "vacation.ended",
            target: { type: "user", id: userId, label: userId },
            details: { userId, endsOn: existing.endsOn },
          },
          repos,
        );
      }
      return this.statusOf(userId, undefined, (await this.openLeadIds(repos, userId)).length, today);
    });
    this.deps.logger.info("tatil bitti", { userId, actorUserId: input.actor.userId });
    return ok(status);
  }

  /** Süresi dolan tatilleri siler (zamanlı iş); kişiye zil bildirimi. Silinen kişi sayısını döndürür. */
  async expire(): Promise<number> {
    const today = this.today();
    const gone = await this.deps.uow.run(async (repos) => {
      const expired = await repos.vacations.removeExpired(today);
      for (const v of expired) {
        await this.deps.actions?.record(
          {
            actor: { userId: v.userId },
            action: "vacation.ended",
            target: { type: "user", id: v.userId, label: v.userId },
            details: { userId: v.userId, endsOn: v.endsOn, auto: true },
          },
          repos,
        );
      }
      return expired;
    });
    for (const v of gone) {
      this.deps.logger.info("tatilin süresi doldu", { userId: v.userId, endsOn: v.endsOn });
      await this.deps.poolAlerts
        ?.vacationEnded(v.userId)
        .catch((error: unknown) =>
          this.deps.logger.warn("tatil bitti bildirimi yazılamadı", { userId: v.userId, error }),
        );
    }
    return gone.length;
  }
}
