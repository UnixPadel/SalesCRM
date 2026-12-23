/** İki JSON değeri içerikçe aynı mı (anahtar sırası önemsiz). */
export function sameJson(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => k in y && sameJson(x[k], y[k]));
}

/**
 * Yenilenen listede içeriği değişmeyen satırların eski nesnesini korur; hiçbiri değişmediyse eski diziyi döndürür.
 * Ekrandaki satır, nesnesi aynı kaldıkça yeniden çizilmez.
 */
export function reuseRows<T extends { id: string }>(prev: T[] | null, next: T[]): T[] {
  if (!prev) return next;
  const old = new Map(prev.map((r) => [r.id, r]));
  const out = next.map((r) => {
    const was = old.get(r.id);
    return was && sameJson(was, r) ? was : r;
  });
  return out.length === prev.length && out.every((r, i) => r === prev[i]) ? prev : out;
}
