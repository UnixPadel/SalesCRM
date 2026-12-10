/** Havuzu dağıt (2026-12-10): rastgele ve eşit (fark en çok 1) bölüşüm. */
import { describe, expect, it } from "vitest";
import { isDistributable, planEvenDistribution, shuffled } from "./adminRules";

/** Tekrarlanabilir rastgele dizi (mulberry32). */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
const ids = (n: number, p = "l") => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);
const counts = (plan: { toUserId: string }[]) => {
  const m = new Map<string, number>();
  for (const p of plan) m.set(p.toUserId, (m.get(p.toUserId) ?? 0) + 1);
  return m;
};

describe("planEvenDistribution", () => {
  it("her lead bir kez atanır; kişiler arasındaki fark en çok 1", () => {
    for (const [leads, people] of [
      [34, 5],
      [10, 3],
      [12, 4],
      [1, 3],
      [7, 7],
      [100, 6],
    ] as const) {
      const plan = planEvenDistribution(ids(leads), ids(people, "u"), seeded(leads * 31 + people));
      expect(plan.map((p) => p.leadId).sort()).toEqual(ids(leads).sort());
      const c = [...counts(plan).values()];
      expect(c.reduce((a, b) => a + b, 0)).toBe(leads);
      expect(Math.max(...c) - Math.min(...c)).toBeLessThanOrEqual(1);
      expect(counts(plan).size).toBe(Math.min(leads, people));
    }
  });

  it("aynı kişi iki kez seçilse de bir kez sayılır; kişi ya da lead yoksa boş", () => {
    const plan = planEvenDistribution(ids(4), ["u1", "u1", "u2"], seeded(1));
    expect([...counts(plan).entries()].sort()).toEqual([
      ["u1", 2],
      ["u2", 2],
    ]);
    expect(planEvenDistribution(ids(4), [], seeded(1))).toEqual([]);
    expect(planEvenDistribution([], ["u1"], seeded(1))).toEqual([]);
  });

  it("artan lead'i hep aynı kişi almaz ve lead'ler karışık dağılır", () => {
    const extraTakers = new Set<string>();
    const firstLeadOwners = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const plan = planEvenDistribution(ids(7), ["u1", "u2", "u3"], seeded(seed));
      for (const [u, n] of counts(plan)) if (n === 3) extraTakers.add(u);
      firstLeadOwners.add(plan.find((p) => p.leadId === "l1")!.toUserId);
    }
    expect(extraTakers.size).toBe(3);
    expect(firstLeadOwners.size).toBe(3);
  });
});

describe("shuffled ve isDistributable", () => {
  it("karıştırma girdiyi değiştirmez, öğeleri korur", () => {
    const input = ids(10);
    const out = shuffled(input, seeded(7));
    expect(input).toEqual(ids(10));
    expect([...out].sort()).toEqual([...input].sort());
  });

  it("yalnız havuzdaki açık ve test dışı lead dağıtılır", () => {
    const base = { assignedUserId: null, currentStage: "NEW" as const, isTest: false };
    expect(isDistributable(base)).toBe(true);
    expect(isDistributable({ ...base, assignedUserId: "u1" })).toBe(false);
    expect(isDistributable({ ...base, currentStage: "WON" })).toBe(false);
    expect(isDistributable({ ...base, currentStage: "LOST" })).toBe(false);
    expect(isDistributable({ ...base, isTest: true })).toBe(false);
  });
});
