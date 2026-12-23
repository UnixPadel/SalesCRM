import { describe, expect, it } from "vitest";
import type { StageEvent } from "./lead";
import { currentRound, lostReturnCutoff, lostReturnOf, tasksAfterReturn } from "./lostReturn";
import type { StageCode } from "./stage";

const ev = (sequence: number, stageCode: StageCode, over: Partial<StageEvent> = {}): StageEvent => ({
  id: `e${sequence}`,
  leadId: "l1",
  changeId: `c${sequence}`,
  stageCode,
  occurredAt: new Date(Date.UTC(2026, 0, sequence)),
  sequence,
  actorUserId: null,
  origin: stageCode === "NEW" ? "system" : "manual",
  value: null,
  lostReasonCode: null,
  qualificationAnswers: null,
  undoneAt: null,
  ...over,
});

describe("lostReturnCutoff", () => {
  it("takvim yılı; 29 Şubat 28 Şubat'a iner", () => {
    expect(lostReturnCutoff(new Date("2026-12-23T09:00:00Z")).toISOString()).toBe("2025-12-23T09:00:00.000Z");
    expect(lostReturnCutoff(new Date("2028-02-29T09:00:00Z")).toISOString()).toBe("2027-02-28T09:00:00.000Z");
  });
});

describe("lostReturnOf", () => {
  it("açılış olayı ve geri alınmış Kaybedildi dönüş değildir", () => {
    expect(lostReturnOf([ev(1, "NEW")])).toBeNull();
    expect(lostReturnOf([ev(1, "NEW"), ev(2, "LOST")])).toBeNull();
    expect(lostReturnOf([ev(1, "NEW"), ev(2, "LOST", { undoneAt: new Date() }), ev(3, "NEW")])).toBeNull();
  });
  it("son dönüşü verir; bu tur ondan başlar", () => {
    const events = [ev(1, "NEW"), ev(2, "LOST"), ev(3, "NEW"), ev(4, "LOST"), ev(5, "NEW"), ev(6, "CONTACTED")];
    expect(lostReturnOf(events)?.id).toBe("e5");
    expect(currentRound(events).map((e) => e.id)).toEqual(["e5", "e6"]);
  });
});

describe("tasksAfterReturn", () => {
  const tasks = [1, 2, 3].map((d) => ({ d, createdAt: new Date(Date.UTC(2026, 0, d)) }));
  it("yalnız dönen lead'de Kaybedildi'den önceki işleri eler", () => {
    expect(tasksAfterReturn(tasks, [ev(1, "NEW"), ev(2, "CONTACTED")])).toHaveLength(3);
    expect(tasksAfterReturn(tasks, [ev(1, "NEW"), ev(2, "LOST"), ev(3, "NEW")]).map((t) => t.d)).toEqual([2, 3]);
  });
});
