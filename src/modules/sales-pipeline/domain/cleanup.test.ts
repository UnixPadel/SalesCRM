import { describe, expect, it } from "vitest";
import { cleanupInfo, type CleanupInput } from "./cleanup";

/** Lead temizliği grupları (2026-12-15): öncelik sırası ve gün hesapları. */
const NOW = new Date("2026-12-15T10:00:00Z");
const TZ = "Europe/Istanbul";
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const daysAhead = (n: number) => new Date(NOW.getTime() + n * 86_400_000);
const ch = (count: number) => ({
  count,
  firstAt: daysAgo(5),
  lastAt: daysAgo(5),
  firstReplyAt: null,
  firstReplyEstimated: false,
});

const input = (over: Partial<CleanupInput> = {}): CleanupInput => ({
  currentStage: "CONTACTED",
  createdAt: daysAgo(100),
  installTimeline: null,
  openActivities: 1,
  nextActivity: { dueAt: daysAhead(3) },
  contact: { state: "contacted", replied: true, lastAt: daysAgo(5), channels: { call: ch(2) } },
  ...over,
});

const seg = (over: Partial<CleanupInput>) => cleanupInfo(input(over), NOW, TZ)?.segment ?? null;

describe("cleanupInfo", () => {
  it("kazanılan ve kaybedilen grupsuz", () => {
    expect(cleanupInfo(input({ currentStage: "WON" }), NOW, TZ)).toBeNull();
    expect(cleanupInfo(input({ currentStage: "LOST" }), NOW, TZ)).toBeNull();
  });

  it("Yeni aşaması her şeyden önce; yaş oluşturulmadan", () => {
    const r = cleanupInfo(input({ currentStage: "NEW", openActivities: 0, nextActivity: null }), NOW, TZ);
    expect(r).toMatchObject({ segment: "new", ageDays: 100 });
  });

  it("dönüş yoksa ulaşılamadı; iki kanal denendiyse kapatma önerilir", () => {
    const one = cleanupInfo(
      input({ contact: { state: "contacted", replied: false, lastAt: daysAgo(3), channels: { call: ch(3) } } }),
      NOW,
      TZ,
    );
    expect(one).toMatchObject({ segment: "unreached", channelsTried: 1, closeSuggested: false });
    const two = cleanupInfo(
      input({
        contact: { state: "contacted", replied: false, lastAt: daysAgo(3), channels: { call: ch(1), whatsapp: ch(1) } },
      }),
      NOW,
      TZ,
    );
    expect(two).toMatchObject({ segment: "unreached", channelsTried: 2, closeSuggested: true });
    expect(seg({ contact: { state: "never", replied: false, lastAt: null, channels: {} } })).toBe("unreached");
  });

  it("geçmişi bilinmeyen eski kayıt ulaşılamadı sayılmaz", () => {
    expect(seg({ contact: { state: "legacy", replied: false, lastAt: null, channels: {} } })).toBe("stale");
  });

  it("açık iş yoksa sonraki adımı yok (dönüş alınmış lead)", () => {
    expect(seg({ openActivities: 0, nextActivity: null, installTimeline: "m0_3" })).toBe("no_next_step");
  });

  it("sıcak, bekleyen, eski, plana göre", () => {
    expect(seg({ installTimeline: "m0_3" })).toBe("hot");
    expect(seg({ nextActivity: { dueAt: daysAhead(45) } })).toBe("parked");
    expect(seg({ nextActivity: { dueAt: daysAhead(30) } })).toBe("on_track");
    expect(seg({ contact: { state: "contacted", replied: true, lastAt: daysAgo(61), channels: {} } })).toBe("stale");
    expect(seg({ contact: { state: "contacted", replied: true, lastAt: daysAgo(60), channels: {} } })).toBe("on_track");
  });

  it("bekleyen eskiden önce: bilerek ileri tarihli lead eski sayılmaz", () => {
    expect(
      seg({
        nextActivity: { dueAt: daysAhead(40) },
        contact: { state: "contacted", replied: true, lastAt: daysAgo(90), channels: {} },
      }),
    ).toBe("parked");
  });
});
