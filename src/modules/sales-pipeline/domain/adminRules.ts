/**
 * Yönetim işlemlerinin saf kuralları (Faz 7b bölge kuralları, 7d kişi birleştirme). Veritabanı ve HTTP bilmez.
 */
import { RuleError, err, ok, type Result } from "../../shared/kernel";
import { resolveAssignee, type TerritoryRule } from "./assignment";
import type { Lead, Person } from "./lead";
import { isTerminal } from "./stage";

/**
 * Bölge kuralı girdisi → kural. `activeUserIds` verilirse sorumlu ve yedek aktif satış kullanıcısı olmalıdır
 * (dizin okunamıyorsa null: süzme yapılmaz, fail-open).
 */
export function parseTerritoryRule(
  raw: unknown,
  activeUserIds: ReadonlySet<string> | null,
): Result<TerritoryRule, RuleError> {
  const r = (raw ?? {}) as Record<string, unknown>;
  const countryCode = String(r["countryCode"] ?? "")
    .trim()
    .toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode)) {
    return err(new RuleError("territory.country_invalid", "Ülke iki harfli kod olmalı (ör. TR).", { countryCode }));
  }
  const assignedUserId = String(r["assignedUserId"] ?? "").trim();
  if (!assignedUserId) return err(new RuleError("territory.user_required", "Sorumlu seçilmeli."));
  const fallback = String(r["fallbackUserId"] ?? "").trim();
  const fallbackUserId = fallback || null;
  if (fallbackUserId === assignedUserId) {
    return err(new RuleError("territory.fallback_same", "Yedek, sorumludan farklı biri olmalı."));
  }
  if (activeUserIds) {
    const inactive = [assignedUserId, fallbackUserId].filter((u): u is string => u !== null && !activeUserIds.has(u));
    if (inactive.length) {
      return err(
        new RuleError("territory.user_inactive", "Seçilen kullanıcı aktif bir satış kullanıcısı değil.", {
          userIds: inactive,
        }),
      );
    }
  }
  return ok({ countryCode, assignedUserId, fallbackUserId });
}

export interface PoolAssignment {
  leadId: string;
  toUserId: string;
}

/**
 * "Havuza uygula": kuralı olan ülkelerin açık havuz lead'leri kural sahibine (pasifse yedeğe) atanır. Test lead'i,
 * kapanmış lead ve içe aktarmada başka sorumluya etiketlenmiş lead (`extra_answers.excel_owner`) atlanır. Kural
 * sahibi tatildeyse lead havuzda kalır (ekip üstlenir).
 */
export function planPoolAssignment(
  leads: readonly Pick<Lead, "id" | "country" | "assignedUserId" | "currentStage" | "isTest" | "extraAnswers">[],
  rules: readonly TerritoryRule[],
  unavailable: ReadonlySet<string> = new Set(),
  onVacation: ReadonlySet<string> = new Set(),
): PoolAssignment[] {
  const out: PoolAssignment[] = [];
  for (const l of leads) {
    if (l.assignedUserId !== null || l.isTest || isTerminal(l.currentStage)) continue;
    if (typeof l.extraAnswers["excel_owner"] === "string") continue;
    const toUserId = resolveAssignee(l.country, rules, unavailable, onVacation);
    if (toUserId) out.push({ leadId: l.id, toUserId });
  }
  return out;
}

/** Fisher–Yates; `random` [0, 1) verir (test sabit dizi verir). Girdiyi değiştirmez. */
export function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * "Havuzu dağıt" (2026-12-10): lead'ler seçilen kişilere rastgele ve eşit dağıtılır. Lead'ler karıştırılıp kişilere
 * sırayla verilir; kişi sırası da karışık olduğundan artan birer lead'i hep aynı kişiler almaz. Kişiler arasındaki
 * fark en çok 1'dir. Kişi yoksa boş.
 */
export function planEvenDistribution(
  leadIds: readonly string[],
  userIds: readonly string[],
  random: () => number,
): PoolAssignment[] {
  const people = shuffled([...new Set(userIds)], random);
  if (!people.length) return [];
  return shuffled(leadIds, random).map((leadId, i) => ({ leadId, toUserId: people[i % people.length]! }));
}

/** Havuzda dağıtılabilecek lead: açık ve test dışı (içe aktarma etiketi olsa da). */
export const isDistributable = (l: Pick<Lead, "assignedUserId" | "currentStage" | "isTest">): boolean =>
  l.assignedUserId === null && !l.isTest && !isTerminal(l.currentStage);

export interface NonSalesReassignPlan {
  /** Kural sahibine (o uygun değilse yedeğe) aktarılacak lead'ler. */
  moves: (PoolAssignment & { fromUserId: string })[];
  /** Ülkesinde uygun kural olmadığı için yerinde kalan lead'ler (ülke yoksa `countryCode` null). */
  noRule: { leadId: string; fromUserId: string; countryCode: string | null }[];
}

/**
 * "Satışçı olmayanların lead'lerini aktar" (2026-11-19): sorumlusu aktif satış kullanıcısı olmayan (pasif, muhasebe,
 * gözlemci ya da dizinde hiç olmayan) her lead, ülkesinin kural sahibine (o uygun değilse yedeğe) aktarılır. Açık,
 * kapanmış ve test lead'leri dahildir: amaç listelerde satışçı olmayan sorumlu kalmamasıdır. Ülkesinde uygun kural
 * olmayan lead'e dokunulmaz ve ayrıca raporlanır. Havuz lead'leri bu işlemin konusu değildir.
 */
export function planNonSalesReassignment(
  leads: readonly Pick<Lead, "id" | "country" | "assignedUserId">[],
  rules: readonly TerritoryRule[],
  activeSales: ReadonlySet<string>,
): NonSalesReassignPlan {
  // Kural sahibi de satışçı değilse (pasif ya da rolü değişmiş) atlanır: yalnız aktif satış kullanıcısına aktarılır.
  const unavailable = new Set(
    rules.flatMap((r) => [r.assignedUserId, r.fallbackUserId]).filter((u): u is string => !!u && !activeSales.has(u)),
  );
  const plan: NonSalesReassignPlan = { moves: [], noRule: [] };
  for (const l of leads) {
    const from = l.assignedUserId;
    if (from === null || activeSales.has(from)) continue;
    const toUserId = resolveAssignee(l.country, rules, unavailable);
    if (toUserId) plan.moves.push({ leadId: l.id, toUserId, fromUserId: from });
    else plan.noRule.push({ leadId: l.id, fromUserId: from, countryCode: l.country ? l.country.toUpperCase() : null });
  }
  return plan;
}

export interface PersonMergePlan {
  /** Hedef kişide değişecek alanlar (boş olanlar kaynaktan dolar). */
  targetPatch: Partial<Pick<Person, "emailNormalized" | "phoneE164" | "company" | "country" | "organizationId">>;
  /** Hedefe taşınan e-posta / telefon kaynaktan düşer (kişi başına tekil). */
  sourcePatch: Partial<Pick<Person, "emailNormalized" | "phoneE164">>;
}

/**
 * Kişi birleştirme kuralı: hedef kalır, kaynak hedefi gösterir. Aynı kişi, zaten birleşmiş kaynak ya da birleşmiş
 * hedef (zincir / döngü) reddedilir.
 */
export function planPersonMerge(target: Person, source: Person): Result<PersonMergePlan, RuleError> {
  if (target.id === source.id) {
    return err(new RuleError("person.merge_invalid", "Kişi kendisiyle birleştirilemez.", { reason: "same" }));
  }
  if (source.mergedIntoId !== null) {
    return err(new RuleError("person.merge_invalid", "Kaynak kişi zaten birleştirilmiş.", { reason: "source_merged" }));
  }
  if (target.mergedIntoId !== null) {
    return err(
      new RuleError("person.merge_invalid", "Hedef kişi başka bir kişiye birleştirilmiş.", {
        reason: "target_merged",
      }),
    );
  }
  const targetPatch: PersonMergePlan["targetPatch"] = {};
  const sourcePatch: PersonMergePlan["sourcePatch"] = {};
  if (!target.emailNormalized && source.emailNormalized) {
    targetPatch.emailNormalized = source.emailNormalized;
    sourcePatch.emailNormalized = null;
  }
  if (!target.phoneE164 && source.phoneE164) {
    targetPatch.phoneE164 = source.phoneE164;
    sourcePatch.phoneE164 = null;
  }
  if (!target.company.trim() && source.company.trim()) targetPatch.company = source.company;
  if (!target.country && source.country) targetPatch.country = source.country;
  if (!target.organizationId && source.organizationId) targetPatch.organizationId = source.organizationId;
  return ok({ targetPatch, sourcePatch });
}
