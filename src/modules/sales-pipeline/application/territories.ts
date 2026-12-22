/**
 * Bölge kuralları yönetimi (Faz 7b, "Bölgeler" sekmesi): ülke → sorumlu / yedek. Yalnız yönetici.
 *  - Özet: kurallar (ülkedeki lead ve havuz sayısı, pasif kullanıcı işareti) + lead'i olup kuralı olmayan ülkeler.
 *  - Kaydet / kaldır: kural yalnız **yeni** lead'in otomatik atamasını belirler; mevcut lead'e dokunmaz.
 *  - Havuza uygula: kuralı olan ülkelerin açık havuz lead'leri kural sahibine atanır. Önce kuru çalıştırma sonucu
 *    gösterilir; uygulama tek transaction'dır ve lead başına bildirim göndermez (toplu işlem).
 *  - Havuzu dağıt (2026-12-10): havuzdaki bütün açık lead'ler seçilen satışçılara rastgele ve eşit dağıtılır;
 *    yöneticiler seçilemez (2026-12-17).
 * Görünürlük değişmez: satışçı bütün havuzu görmeye devam eder.
 */
import { RuleError, err, ok, type Result } from "../../shared/kernel";
import {
  calendarDay,
  isDistributable,
  isTerminal,
  parseTerritoryRule,
  planEvenDistribution,
  planNonSalesReassignment,
  planPoolAssignment,
  type DomainEvent,
  type TerritoryRule,
} from "../domain";
import { bulkDetails } from "./actionLog";
import { requireAdmin } from "./permissions";
import type { Actor, UseCaseDeps } from "./types";

export interface TerritoryRow {
  rule: TerritoryRule;
  /** Ülkedeki (test dışı) lead sayısı ve bunlardan açık olup havuzda bekleyenler. */
  leadCount: number;
  poolCount: number;
  /** Kullanıcı pasif mi; dizin okunamadıysa null. */
  assignedInactive: boolean | null;
  fallbackInactive: boolean | null;
  /** Kişi bugün tatilde mi (2026-12-10): sahibi tatildeyse yeni lead havuza düşer. */
  assignedOnVacation: boolean;
  fallbackOnVacation: boolean;
}

export interface TerritoryOverview {
  rules: TerritoryRow[];
  /** Lead'i olup kuralı olmayan ülkeler (çoktan aza). */
  uncovered: { countryCode: string; leadCount: number; poolCount: number }[];
}

export interface PoolApplyResult {
  dryRun: boolean;
  total: number;
  byUser: { userId: string; count: number }[];
}

export interface PoolDistributeResult {
  dryRun: boolean;
  /** Dağıtılan (kuru çalıştırmada: dağıtılacak) lead sayısı. */
  total: number;
  /** Kişi başına lead (kuru çalıştırmada artan birer lead'i kimin alacağı henüz belli değildir). */
  byUser: { userId: string; count: number }[];
  /** Onay ile yazma arasında başkasının üstlendiği, atlanan lead sayısı. */
  skipped: number;
}

export interface NonSalesReassignResult {
  dryRun: boolean;
  /** Aktarılan (kuru çalıştırmada: aktarılacak) lead sayısı. */
  total: number;
  /** Lead'lerin gideceği satışçılar. */
  byUser: { userId: string; count: number }[];
  /** Lead'lerin alınacağı, satışçı olmayan sorumlular (aktarılan + yerinde kalan). */
  fromUsers: { userId: string; count: number }[];
  /** Ülkesinde uygun kural olmadığı için yerinde kalanlar, ülkeye göre (ülkesi yoksa null). */
  noRule: { countryCode: string | null; count: number }[];
}

const countBy = <K>(keys: readonly K[]): [K, number][] => {
  const m = new Map<K, number>();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
};

export class TerritoryAdmin {
  constructor(private readonly deps: UseCaseDeps) {}

  private async inactive(): Promise<ReadonlySet<string> | null> {
    return (await this.deps.team?.inactiveUserIds?.()) ?? null;
  }

  async overview(actor: Actor): Promise<Result<TerritoryOverview, RuleError>> {
    const allowed = requireAdmin(actor, "territory");
    if (!allowed.ok) return allowed;
    const inactive = await this.inactive();
    const today = calendarDay(this.deps.clock.now(), this.deps.timeZone);
    return this.deps.uow.run(async (repos) => {
      const [rules, leads, onVacation] = await Promise.all([
        repos.territories.all(),
        repos.leads.list({ includeTest: false }),
        repos.vacations.activeUserIds(today),
      ]);
      const byCountry = new Map<string, { leadCount: number; poolCount: number }>();
      for (const l of leads) {
        if (!l.country) continue;
        const c = byCountry.get(l.country) ?? { leadCount: 0, poolCount: 0 };
        c.leadCount += 1;
        if (l.assignedUserId === null && !isTerminal(l.currentStage)) c.poolCount += 1;
        byCountry.set(l.country, c);
      }
      const covered = new Set(rules.map((r) => r.countryCode.toUpperCase()));
      return ok({
        rules: rules
          .map((rule) => ({
            rule,
            ...(byCountry.get(rule.countryCode.toUpperCase()) ?? { leadCount: 0, poolCount: 0 }),
            assignedInactive: inactive ? inactive.has(rule.assignedUserId) : null,
            fallbackInactive:
              rule.fallbackUserId === null ? false : inactive ? inactive.has(rule.fallbackUserId) : null,
            assignedOnVacation: onVacation.has(rule.assignedUserId),
            fallbackOnVacation: rule.fallbackUserId !== null && onVacation.has(rule.fallbackUserId),
          }))
          .sort((a, b) => a.rule.countryCode.localeCompare(b.rule.countryCode)),
        uncovered: [...byCountry]
          .filter(([cc]) => !covered.has(cc))
          .map(([countryCode, c]) => ({ countryCode, ...c }))
          .sort((a, b) => b.leadCount - a.leadCount || a.countryCode.localeCompare(b.countryCode)),
      });
    });
  }

  async save(input: { actor: Actor; fields: unknown }): Promise<Result<TerritoryRule, RuleError>> {
    const allowed = requireAdmin(input.actor, "territory");
    if (!allowed.ok) return allowed;
    const active = (await this.deps.team?.activeSalesUserIds()) ?? null;
    const parsed = parseTerritoryRule(input.fields, active ? new Set(active) : null);
    if (!parsed.ok) return parsed;
    await this.deps.uow.run((repos) => repos.territories.upsert(parsed.value, this.deps.clock.now()));
    this.deps.logger.info("bölge kuralı kaydedildi", {
      countryCode: parsed.value.countryCode,
      assignedUserId: parsed.value.assignedUserId,
      fallbackUserId: parsed.value.fallbackUserId,
      actorUserId: input.actor.userId,
    });
    return ok(parsed.value);
  }

  async remove(input: { actor: Actor; countryCode: string }): Promise<Result<true, RuleError>> {
    const allowed = requireAdmin(input.actor, "territory");
    if (!allowed.ok) return allowed;
    const cc = input.countryCode.trim().toUpperCase();
    const removed = await this.deps.uow.run((repos) => repos.territories.remove(cc));
    if (!removed) return err(new RuleError("not_found", `Bölge kuralı bulunamadı: ${cc}`, { countryCode: cc }));
    this.deps.logger.info("bölge kuralı kaldırıldı", { countryCode: cc, actorUserId: input.actor.userId });
    return ok(true);
  }

  async applyToPool(input: { actor: Actor; dryRun: boolean }): Promise<Result<PoolApplyResult, RuleError>> {
    const allowed = requireAdmin(input.actor, "territory");
    if (!allowed.ok) return allowed;
    const inactive = (await this.inactive()) ?? new Set<string>();
    const today = calendarDay(this.deps.clock.now(), this.deps.timeZone);
    const result = await this.deps.uow.run(async (repos): Promise<PoolApplyResult> => {
      const [rules, leads, onVacation] = await Promise.all([
        repos.territories.all(),
        repos.leads.list({ owner: null }),
        repos.vacations.activeUserIds(today),
      ]);
      const plan = planPoolAssignment(leads, rules, inactive, onVacation);
      const counts = new Map<string, number>();
      const now = this.deps.clock.now();
      for (const p of plan) {
        counts.set(p.toUserId, (counts.get(p.toUserId) ?? 0) + 1);
        if (!input.dryRun) await repos.leads.updateAssignee(p.leadId, p.toUserId, now);
      }
      return {
        dryRun: input.dryRun,
        total: plan.length,
        byUser: [...counts].map(([userId, count]) => ({ userId, count })).sort((a, b) => b.count - a.count),
      };
    });
    if (!input.dryRun) {
      this.deps.logger.info("bölge kuralları havuza uygulandı", {
        total: result.total,
        byUser: result.byUser,
        actorUserId: input.actor.userId,
      });
    }
    return ok(result);
  }

  /**
   * Havuzu dağıt (yalnız yönetici): havuzdaki bütün açık, test dışı lead'ler seçilen kişilere rastgele ve eşit
   * (fark en çok 1) dağıtılır. Önce kuru çalıştırma; uygulama tek transaction'dır, her lead "hâlâ havuzdaysa"
   * koşuluyla alınır (bu arada üstlenilen atlanır). Lead başına bildirim gitmez; her kişi tek özet alır.
   * Ekip dizini okunabiliyorsa kişiler aktif satış kullanıcısı olmalıdır.
   */
  async distributePool(input: {
    actor: Actor;
    userIds: unknown;
    dryRun: boolean;
  }): Promise<Result<PoolDistributeResult, RuleError>> {
    const allowed = requireAdmin(input.actor, "territory");
    if (!allowed.ok) return allowed;
    const raw = Array.isArray(input.userIds) ? input.userIds : [];
    const userIds = [...new Set(raw.filter((v): v is string => typeof v === "string").map((v) => v.trim()))].filter(
      Boolean,
    );
    if (!userIds.length) {
      return err(new RuleError("pool.users_required", "Dağıtılacak en az bir kişi seçin.", {}));
    }
    const active = (await this.deps.team?.activeSalesUserIds()) ?? null;
    const stranger = active ? userIds.find((id) => !active.includes(id)) : undefined;
    if (stranger) {
      return err(
        new RuleError("pool.user_not_sales", "Yalnız aktif satış kullanıcılarına dağıtılabilir.", { userId: stranger }),
      );
    }
    // 2026-12-17: yöneticiler rastgele dağıtımdan lead almaz (elle atama ve ülke kuralı bundan etkilenmez).
    const reps = (await this.deps.team?.activeRepUserIds?.()) ?? null;
    const manager = reps ? userIds.find((id) => !reps.includes(id)) : undefined;
    if (manager) {
      return err(
        new RuleError("pool.user_is_manager", "Rastgele dağıtımda yöneticiler seçilemez.", { userId: manager }),
      );
    }
    const random = this.deps.random ?? Math.random;
    const now = this.deps.clock.now();
    const outcome = await this.deps.uow.run(async (repos) => {
      const leads = (await repos.leads.list({ owner: null, includeTest: false })).filter(isDistributable);
      const plan = planEvenDistribution(
        leads.map((l) => l.id),
        userIds,
        random,
      );
      const names = new Map(leads.map((l) => [l.id, l.fullName]));
      const done: typeof plan = [];
      // Günlükte kişi başına tek satır.
      const batchId = this.deps.ids.next();
      if (!input.dryRun) {
        for (const p of plan) {
          if (!(await repos.leads.claimFromPool(p.leadId, p.toUserId, now))) continue;
          done.push(p);
          await this.deps.actions?.record(
            {
              actor: input.actor,
              action: "lead.assigned",
              lead: { id: p.leadId, fullName: names.get(p.leadId) },
              details: { from: null, to: p.toUserId, ...bulkDetails(`pool:${p.toUserId}:${batchId}`) },
            },
            repos,
          );
        }
      }
      const counted = input.dryRun ? plan : done;
      const byUser = countBy(counted.map((p) => p.toUserId))
        .map(([userId, count]) => ({ userId, count }))
        .sort((a, b) => b.count - a.count || a.userId.localeCompare(b.userId));
      const result: PoolDistributeResult = {
        dryRun: input.dryRun,
        total: counted.length,
        byUser,
        skipped: plan.length - counted.length,
      };
      if (!input.dryRun) {
        await this.deps.actions?.record(
          {
            actor: input.actor,
            action: "pool.distributed",
            target: { type: "territory" },
            details: { total: result.total, skipped: result.skipped, users: userIds.length, byUser },
          },
          repos,
        );
      }
      return { result, done };
    });
    const { result, done } = outcome;
    if (input.dryRun || !done.length) return ok(result);

    this.deps.logger.info("ortak havuz dağıtıldı", {
      total: result.total,
      skipped: result.skipped,
      byUser: result.byUser,
      actorUserId: input.actor.userId,
    });
    const events: DomainEvent[] = done.map((p) => ({
      type: "LeadAssigned",
      leadId: p.leadId,
      from: null,
      to: p.toUserId,
      actorUserId: input.actor.userId,
      occurredAt: now,
      bulk: true,
    }));
    await this.deps.events.publish(events);
    await this.deps.poolAlerts
      ?.poolDistributed({ byUser: result.byUser, actorUserId: input.actor.userId })
      .catch((error: unknown) => this.deps.logger.warn("dağıtım bildirimi yazılamadı", { error }));
    return ok(result);
  }

  /**
   * Sorumlusu aktif satış kullanıcısı olmayan lead'leri ülkelerinin kural sahibine aktarır (yalnız yönetici). Önce
   * kuru çalıştırma sonucu gösterilir; uygulama tek transaction'dır ve lead başına bildirim göndermez. Ekip dizini
   * okunamıyorsa kimin satışçı olduğu bilinemez: işlem yapılmaz.
   */
  async reassignNonSales(input: { actor: Actor; dryRun: boolean }): Promise<Result<NonSalesReassignResult, RuleError>> {
    const allowed = requireAdmin(input.actor, "territory");
    if (!allowed.ok) return allowed;
    const active = (await this.deps.team?.activeSalesUserIds()) ?? null;
    if (!active) {
      return err(
        new RuleError(
          "territory.directory_unavailable",
          "Kullanıcı tablosu okunamadı; kimin satışçı olduğu bilinemiyor.",
        ),
      );
    }
    const result = await this.deps.uow.run(async (repos): Promise<NonSalesReassignResult> => {
      const [rules, leads] = await Promise.all([repos.territories.all(), repos.leads.list({ includeTest: true })]);
      const plan = planNonSalesReassignment(leads, rules, new Set(active));
      const now = this.deps.clock.now();
      if (!input.dryRun) {
        for (const m of plan.moves) await repos.leads.updateAssignee(m.leadId, m.toUserId, now);
      }
      return {
        dryRun: input.dryRun,
        total: plan.moves.length,
        byUser: countBy(plan.moves.map((m) => m.toUserId)).map(([userId, count]) => ({ userId, count })),
        fromUsers: countBy([...plan.moves, ...plan.noRule].map((m) => m.fromUserId)).map(([userId, count]) => ({
          userId,
          count,
        })),
        noRule: countBy(plan.noRule.map((m) => m.countryCode)).map(([countryCode, count]) => ({
          countryCode,
          count,
        })),
      };
    });
    if (!input.dryRun) {
      this.deps.logger.info("satışçı olmayanların lead'leri aktarıldı", {
        total: result.total,
        byUser: result.byUser,
        actorUserId: input.actor.userId,
      });
    }
    return ok(result);
  }
}
