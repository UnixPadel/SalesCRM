import { describe, expect, it } from "vitest";
import { activeTasks, followUpOf, lostAtOf, nextChainStep, normalizeSteps, type FollowUpChains } from "./followUpChain";
import type { StageEvent } from "./lead";

const H = 3_600_000;
const T0 = new Date("2026-12-01T09:00:00Z");
const at = (hours: number) => new Date(T0.getTime() + hours * H);
const CHAINS: FollowUpChains = {
  noReplyHours: [2, 4, 72, 168, 336, 720, 2160, 4320],
  lostFollowUpHours: [72, 168, 336, 720, 1440, 2160],
};

const lead = (over: Partial<Parameters<typeof followUpOf>[0]> = {}): Parameters<typeof followUpOf>[0] => ({
  id: "l1",
  currentStage: "CONTACTED",
  assignedUserId: "u1",
  isTest: false,
  contactHistoryUnknown: false,
  createdAt: T0,
  ...over,
});

const lostEvent = (occurredAt: Date, undoneAt: Date | null = null): StageEvent => ({
  id: `e${occurredAt.getTime()}`,
  leadId: "l1",
  changeId: "c",
  stageCode: "LOST",
  occurredAt,
  sequence: 1,
  actorUserId: "u1",
  origin: "manual",
  value: null,
  lostReasonCode: "price",
  qualificationAnswers: null,
  undoneAt,
});

describe("zincirin sonraki adımı", () => {
  it("eşikler tekil, pozitif, artan", () => {
    expect(normalizeSteps([72, 0, 2, 72, -1, 4])).toEqual([2, 4, 72]);
    expect(normalizeSteps(undefined)).toEqual([]);
  });

  it("henüz gelmemiş ilk adım; son adım geçtiyse null", () => {
    expect(nextChainStep(T0, CHAINS.noReplyHours, at(1))).toEqual({ at: at(2), hours: 2 });
    expect(nextChainStep(T0, CHAINS.noReplyHours, at(2))).toEqual({ at: at(4), hours: 4 });
    expect(nextChainStep(T0, CHAINS.noReplyHours, at(100))).toEqual({ at: at(168), hours: 168 });
    expect(nextChainStep(T0, CHAINS.noReplyHours, at(4320))).toBeNull();
    expect(nextChainStep(T0, [], at(1))).toBeNull();
  });

  it("dönüş zinciri: açılıştan; dönüş, eski kayıt, test, havuz ya da Kazanıldı'da yok", () => {
    expect(followUpOf(lead(), [], false, CHAINS, at(100))).toEqual({ at: at(168), hours: 168, source: "no_reply" });
    expect(followUpOf(lead(), [], true, CHAINS, at(100))).toBeNull();
    expect(followUpOf(lead({ contactHistoryUnknown: true }), [], false, CHAINS, at(100))).toBeNull();
    expect(followUpOf(lead({ isTest: true }), [], false, CHAINS, at(100))).toBeNull();
    expect(followUpOf(lead({ assignedUserId: null }), [], false, CHAINS, at(100))).toBeNull();
    expect(followUpOf(lead({ currentStage: "WON" }), [], false, CHAINS, at(100))).toBeNull();
    expect(followUpOf(lead(), [], false, null, at(100))).toBeNull();
  });

  it("Kaybedildi zinciri: geri alınmamış son geçişten; dönüş vermiş olsa da sürer", () => {
    const events = [lostEvent(at(0), at(1)), lostEvent(at(10))];
    expect(lostAtOf("l1", events)).toEqual(at(10));
    expect(followUpOf(lead({ currentStage: "LOST" }), events, true, CHAINS, at(100))).toEqual({
      at: at(10 + 168),
      hours: 168,
      source: "lost",
    });
    expect(followUpOf(lead({ currentStage: "LOST" }), [], false, CHAINS, at(100))).toBeNull();
    expect(followUpOf(lead({ currentStage: "LOST" }), events, false, CHAINS, at(10 + 2160))).toBeNull();
  });

  it("Kaybedildi'de yalnız Kaybedildi'den sonra planlanan işler sonraki adımdır", () => {
    const events = [lostEvent(at(10))];
    const tasks = [
      { id: "old", createdAt: at(5) },
      { id: "new", createdAt: at(12) },
    ];
    expect(activeTasks(lead({ currentStage: "LOST" }), tasks, events).map((t) => t.id)).toEqual(["new"]);
    expect(activeTasks(lead(), tasks, events).map((t) => t.id)).toEqual(["old", "new"]);
  });
});
