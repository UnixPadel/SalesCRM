import type { StageEvent } from "./lead";

/**
 * Kaybedildi'den otomatik dönüş (2026-12-23, yönetim kararı): Kaybedildi'ye alınalı 1 takvim yılı dolan lead Yeni
 * lead'e döner. Kişi eliyle geri çekmeden farkı: geçmiş geri alınmaz (`undone_at` yazılmaz), Kaybedildi olayı yerinde
 * kalır ve arkasına `system` kökenli yeni bir NEW olayı eklenir. Yeniden kaybedilirse süre baştan sayılır.
 *
 * Dönen lead'de "bu tur" o olaydan başlar: geri al, yönetici geri çekmesi ve "iletişimli lead Yeni lead'e dönmez"
 * kuralı yalnız bu tura bakar; kayıptan önce açık kalmış işler gizlenir.
 */
export const LOST_RETURN_YEARS = 1;

/** Bu ana kadar (dahil) kaybedilenlerin süresi dolmuştur. 29 Şubat, önceki yıl 28 Şubat sayılır. */
export function lostReturnCutoff(now: Date): Date {
  const d = new Date(now);
  d.setUTCFullYear(d.getUTCFullYear() - LOST_RETURN_YEARS);
  if (d.getUTCMonth() !== now.getUTCMonth()) d.setUTCDate(0);
  return d;
}

/** Lead'in son otomatik dönüş olayı: canlı bir Kaybedildi'den sonra gelen `system` kökenli NEW. Dönmediyse null. */
export function lostReturnOf(events: readonly StageEvent[]): StageEvent | null {
  const live = events.filter((e) => !e.undoneAt).sort((a, b) => a.sequence - b.sequence);
  const firstLost = live.findIndex((e) => e.stageCode === "LOST");
  if (firstLost < 0) return null;
  return live.filter((e, i) => i > firstLost && e.stageCode === "NEW" && e.origin === "system").at(-1) ?? null;
}

/** Bu turun olayları: son dönüş ve sonrası; lead hiç dönmediyse hepsi. */
export function currentRound(events: readonly StageEvent[]): readonly StageEvent[] {
  const back = lostReturnOf(events);
  return back ? events.filter((e) => e.sequence >= back.sequence) : events;
}

/**
 * Dönen lead'in geçerli açık işleri: Kaybedildi'den sonra planlananlar. Kaybedilmeden önce açık kalmış işler bir yıldan
 * eskidir; silinmez ama Bugün'de, listede ve "sonraki adım" hesabında sayılmaz. Dönmemiş lead'de hepsi.
 */
export function tasksAfterReturn<T extends { createdAt: Date }>(
  tasks: readonly T[],
  events: readonly StageEvent[],
): readonly T[] {
  const back = lostReturnOf(events);
  if (!back) return tasks;
  const lostAt = Math.max(
    ...events
      .filter((e) => e.stageCode === "LOST" && !e.undoneAt && e.sequence < back.sequence)
      .map((e) => e.occurredAt.getTime()),
  );
  return tasks.filter((a) => a.createdAt.getTime() >= lostAt);
}
