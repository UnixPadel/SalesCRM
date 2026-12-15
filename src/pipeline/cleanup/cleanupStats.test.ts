import { describe, expect, it } from "vitest";
import type { LeadListDto } from "../../modules/sales-pipeline/api/dto";
import { cleanupStats } from "./cleanupStats";

const day = (iso: string) => iso.slice(0, 10);
const TODAY = "2026-12-15";

const row = (over: Record<string, unknown>) =>
  ({
    assignedUserId: "u1",
    currentStage: "CONTACTED",
    openActivities: 1,
    rotting: false,
    stageEnteredAt: "2026-10-01T09:00:00.000Z",
    contact: { lastAt: "2026-12-01T09:00:00.000Z" },
    cleanup: { segment: "on_track", ageDays: 14, channelsTried: 1, closeSuggested: false },
    ...over,
  }) as unknown as LeadListDto;

describe("cleanupStats", () => {
  it("sorumlu bazında sayar; kapanan lead grupsuz ama bugün kapandıysa işlenmiş sayılır", () => {
    const s = cleanupStats(
      [
        row({
          cleanup: { segment: "new", ageDays: 80, channelsTried: 0, closeSuggested: false },
          openActivities: 0,
          rotting: true,
        }),
        row({
          cleanup: { segment: "no_next_step", ageDays: 5, channelsTried: 1, closeSuggested: false },
          openActivities: 0,
          rotting: true,
        }),
        row({
          assignedUserId: null,
          cleanup: { segment: "unreached", ageDays: 9, channelsTried: 2, closeSuggested: true },
          contact: { lastAt: "2026-12-15T08:00:00.000Z" },
        }),
        row({ currentStage: "LOST", cleanup: null, stageEnteredAt: "2026-12-15T07:00:00.000Z" }),
        row({ currentStage: "WON", cleanup: null }),
      ],
      day,
      TODAY,
    );
    expect(s.open).toBe(3);
    expect(s.totals).toMatchObject({ new: 1, no_next_step: 1, unreached: 1, on_track: 0 });
    expect(s.withoutNextStep).toBe(2);
    expect(s.closeSuggested).toBe(1);
    expect(s.today).toBe(2);
    const u1 = s.byOwner.find((r) => r.ownerId === "u1")!;
    expect(u1).toMatchObject({ open: 2, today: 1, dailyTarget: 1 });
    const pool = s.byOwner.find((r) => r.ownerId === null)!;
    expect(pool).toMatchObject({ open: 1, today: 1, dailyTarget: 1 });
  });

  it("günlük norm iş yükü gruplarından, 10 iş gününe bölünür", () => {
    const rows = Array.from({ length: 25 }, () =>
      row({ cleanup: { segment: "new", ageDays: 1, channelsTried: 0, closeSuggested: false } }),
    );
    rows.push(row({ cleanup: { segment: "hot", ageDays: 1, channelsTried: 0, closeSuggested: false } }));
    expect(cleanupStats(rows, day, TODAY).byOwner[0]?.dailyTarget).toBe(3);
  });
});
