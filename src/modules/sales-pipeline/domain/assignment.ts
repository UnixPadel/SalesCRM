export interface TerritoryRule {
  countryCode: string;
  assignedUserId: string;
  fallbackUserId: string | null;
}

export interface AssigneeChoice {
  /** Lead'in sahibi; null = ortak havuz. */
  userId: string | null;
  /**
   * Lead, sahibi olacak kişi tatilde olduğu için havuza düştüyse o kişi (ekip "havuzda yeni lead" bildirimi alır);
   * kural yoksa ya da kişiler pasifse null.
   */
  pooledForUserId: string | null;
}

/**
 * Ülke → satışçı (Genel plan, CreateLeadFromAd adım 3). Kural yoksa ortak havuz.
 *  - `unavailable` (pasif kullanıcı): atlanır, yedeğe geçilir; yedek de yoksa havuz.
 *  - `onVacation` (tatildeki kullanıcı, 2026-12-10): lead yedeğe değil doğrudan ortak havuza düşer; ekip üstlenir.
 *    Sahip pasif, yedek tatildeyse de havuz.
 */
export function chooseAssignee(
  country: string | null | undefined,
  rules: readonly TerritoryRule[],
  unavailable: ReadonlySet<string> = new Set(),
  onVacation: ReadonlySet<string> = new Set(),
): AssigneeChoice {
  const pool = (pooledForUserId: string | null = null): AssigneeChoice => ({ userId: null, pooledForUserId });
  const cc = (country ?? "").toUpperCase();
  const rule = rules.find((r) => r.countryCode.toUpperCase() === cc);
  if (!rule) return pool();
  if (onVacation.has(rule.assignedUserId)) return pool(rule.assignedUserId);
  if (!unavailable.has(rule.assignedUserId)) return { userId: rule.assignedUserId, pooledForUserId: null };
  const fallback = rule.fallbackUserId;
  if (!fallback || unavailable.has(fallback)) return pool();
  if (onVacation.has(fallback)) return pool(fallback);
  return { userId: fallback, pooledForUserId: null };
}

/** Yalnız sahip: `chooseAssignee(...).userId`. */
export function resolveAssignee(
  country: string | null | undefined,
  rules: readonly TerritoryRule[],
  unavailable: ReadonlySet<string> = new Set(),
  onVacation: ReadonlySet<string> = new Set(),
): string | null {
  return chooseAssignee(country, rules, unavailable, onVacation).userId;
}
