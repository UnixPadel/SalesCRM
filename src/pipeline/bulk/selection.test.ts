import { describe, expect, it } from "vitest";
import type { ReferenceDto, StageCodeDto } from "../../modules/sales-pipeline/api/dto";
import {
  BULK_ASSIGN_CHUNK,
  checkState,
  previewStage,
  previewStatus,
  runChunks,
  skippedByReason,
  toggleIds,
  uniqueLeads,
  type BulkLead,
} from "./selection";

const STAGES = (["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL", "WON", "LOST"] as StageCodeDto[]).map((code) => ({
  code,
  isTerminal: code === "WON" || code === "LOST",
})) as ReferenceDto["stages"];
const lead = (id: string, stage: StageCodeDto = "NEW", ownerId: string | null = "rep"): BulkLead => ({
  id,
  name: id.toUpperCase(),
  stage,
  status: null,
  ownerId,
  contacted: false,
});

describe("toplu seçim", () => {
  it("işaretler, kaldırır; aynı lead bir kez sayılır", () => {
    const a = toggleIds(new Set(["x"]), ["a", "b"], true);
    expect([...a]).toEqual(["x", "a", "b"]);
    expect([...toggleIds(a, ["x", "a"], false)]).toEqual(["b"]);
    expect(uniqueLeads([lead("a"), lead("b"), lead("a")]).map((l) => l.id)).toEqual(["a", "b"]);
  });

  it("tümünü seç: hiçbiri, bir kısmı, hepsi", () => {
    expect(checkState(new Set(), [])).toBe("none");
    expect(checkState(new Set(["z"]), ["a", "b"])).toBe("none");
    expect(checkState(new Set(["a"]), ["a", "b"])).toBe("some");
    expect(checkState(new Set(["a", "b"]), ["a", "b"])).toBe("all");
  });
});

describe("onay penceresindeki sayılar", () => {
  const leads = [lead("a"), lead("b", "PROPOSAL", null), lead("c", "WON"), lead("d", "LOST"), lead("e", "CONTACTED")];

  it("Kaybedildi: açık lead'lerin hepsi; satışçıda havuzdan geçecekler sayılır", () => {
    const p = previewStage(leads, "LOST", STAGES, false);
    expect(p.go.map((l) => l.id)).toEqual(["a", "b", "e"]);
    expect(p).toMatchObject({ closed: 2, ahead: 0, claimed: 1 });
    expect(previewStage(leads, "LOST", STAGES, true).claimed).toBe(0);
  });

  it("ileri aşama: aynı aşamadaki ve ilerideki lead ayrı sayılır", () => {
    const p = previewStage(leads, "CONTACTED", STAGES, true);
    expect(p.go.map((l) => l.id)).toEqual(["a"]);
    expect(p).toMatchObject({ closed: 2, ahead: 2, noContact: 0, claimed: 0 });
  });

  it("satışçı iletişim kaydı olmayan lead'i ilerletemez; Kaybedildi'ye alabilir", () => {
    const mixed = [lead("a", "NEW", null), { ...lead("b", "NEW", null), contacted: true }];
    const p = previewStage(mixed, "PROPOSAL", STAGES, false);
    expect(p.go.map((l) => l.id)).toEqual(["b"]);
    expect(p).toMatchObject({ noContact: 1, claimed: 1 });
    expect(previewStage(mixed, "LOST", STAGES, false)).toMatchObject({ noContact: 0, claimed: 2 });
  });
});

describe("müşteri durumu özeti", () => {
  const RULES = { statusStages: { interested: "QUALIFIED", not_interested: "LOST" } } as Parameters<
    typeof previewStatus
  >[2];
  const leads: BulkLead[] = [
    lead("a"),
    { ...lead("b", "CONTACTED", null), contacted: true },
    lead("c", "PROPOSAL"),
    lead("d", "LOST"),
    { ...lead("e", "QUALIFIED"), status: "interested" },
  ];

  it("olumlu durum yalnız gerideki lead'i taşır; aynı durumdaki atlanır", () => {
    const p = previewStatus(leads, "interested", RULES, true);
    expect(p.go.map((l) => l.id)).toEqual(["a", "b", "c", "d"]);
    expect(p).toMatchObject({ same: 1, target: "QUALIFIED", moved: 2, noContact: 0, claimed: 0 });
  });

  it("satışçı: iletişim kaydı olmayan lead taşınacaksa atlanır, havuzdan geçecek sayılır", () => {
    const p = previewStatus(leads, "interested", RULES, false);
    expect(p.go.map((l) => l.id)).toEqual(["b", "c", "d"]);
    expect(p).toMatchObject({ moved: 1, noContact: 1, claimed: 1 });
  });

  it("İlgisiz açık lead'lerin hepsini Kaybedildi yapar; durum boşaltmak aşamaya dokunmaz", () => {
    expect(previewStatus(leads, "not_interested", RULES, false)).toMatchObject({
      target: "LOST",
      moved: 4,
      noContact: 0,
      same: 0,
    });
    const clear = previewStatus(leads, null, RULES, true);
    expect(clear.go.map((l) => l.id)).toEqual(["e"]);
    expect(clear).toMatchObject({ same: 4, target: null, moved: 0 });
  });
});

describe("parça parça gönderim", () => {
  const done = (ids: string[]) => ({ done: ids.map((leadId) => ({ leadId, changeId: "c" + leadId })), skipped: [] });

  it("sırayla yollar, ilerlemeyi bildirir", async () => {
    const sent: string[][] = [];
    const progress: number[] = [];
    const r = await runChunks(
      ["1", "2", "3", "4", "5"],
      async (part) => (sent.push(part), done(part)),
      (n) => progress.push(n),
      2,
    );
    expect(sent).toEqual([["1", "2"], ["3", "4"], ["5"]]);
    expect(progress).toEqual([2, 4, 5]);
    expect(r.done).toHaveLength(5);
    expect(r).toMatchObject({ missing: 0, error: null });
  });

  it("sorumlu değişimi sunucunun istek sınırını aşmaz: 2.000'den büyük seçim bölünür", async () => {
    // Sunucudaki BULK_ASSIGN_MAX.
    expect(BULK_ASSIGN_CHUNK).toBe(2000);
    const ids = Array.from({ length: 2001 }, (_, i) => `l${i}`);
    const sizes: number[] = [];
    const r = await runChunks(
      ids,
      async (part) => (sizes.push(part.length), done(part)),
      () => undefined,
      BULK_ASSIGN_CHUNK,
    );
    expect(sizes).toEqual([2000, 1]);
    expect(r.done).toHaveLength(ids.length);
  });

  it("ortada kopunca durur ve yapılanı korur; ilk parçada hata fırlatır", async () => {
    let n = 0;
    const r = await runChunks(
      ["1", "2", "3", "4", "5"],
      async (part) => {
        if (++n === 2) throw new Error("ağ");
        return done(part);
      },
      () => undefined,
      2,
    );
    expect(n).toBe(2);
    expect(r.done.map((d) => d.leadId)).toEqual(["1", "2"]);
    expect(r.missing).toBe(3);
    await expect(
      runChunks(
        ["1"],
        () => Promise.reject(new Error("ağ")),
        () => undefined,
      ),
    ).rejects.toThrow("ağ");
  });
});

it("atlananlar nedene göre toplanır, ad seçimden gelir", () => {
  expect(
    skippedByReason(
      [
        { leadId: "a", code: "stage.terminal" },
        { leadId: "b", code: "not_found" },
        { leadId: "c", code: "stage.terminal" },
      ],
      [lead("a"), lead("c")],
    ),
  ).toEqual([
    { code: "stage.terminal", names: ["A", "C"] },
    { code: "not_found", names: ["b"] },
  ]);
});
