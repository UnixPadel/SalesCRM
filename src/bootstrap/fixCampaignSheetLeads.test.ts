import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgliteDb, migrate, MIGRATIONS_DIR, readMigrations, type Db } from "../modules/shared/db";
import { FixedClock, silentLogger, unwrap, uuidGenerator } from "../modules/shared/kernel";
import { createSalesPipeline, type SalesPipeline } from "../modules/sales-pipeline/application";
import { isLegacyImport } from "../modules/sales-pipeline/domain";
import { PgUnitOfWork } from "../modules/sales-pipeline/infrastructure";
import { restoreCheckpoint } from "./checkpoints";
import {
  applyCampaignSheetFix,
  CAMPAIGN_SHEET_NOTE_PREFIX,
  findCampaignSheetLeads,
  formDayFromNotes,
} from "./fixCampaignSheetLeads";

const ADMIN = { userId: "21", isAdmin: true };
const IMPORTED = new Date("2026-12-14T06:48:00Z");
const SINCE = new Date("2026-12-13T00:00:00Z");
const NOW = new Date("2026-12-14T10:00:00Z");
const clock = new FixedClock(IMPORTED);
let db: Db;
let sp: SalesPipeline;

const note = (day: string) => `${CAMPAIGN_SHEET_NOTE_PREFIX} · Sayfa: Padel Court\nForm tarihi: ${day}\nPlatform: ig`;
async function lead(email: string, notes: string, over: { owner?: string | null; at?: Date } = {}) {
  clock.set(over.at ?? IMPORTED);
  return unwrap(
    await sp.createLead.execute({
      source: "manual",
      fullName: "Sentetik",
      email,
      notes,
      assignedUserId: over.owner ?? null,
      actor: ADMIN,
    }),
  ).lead.id;
}
const row = async (id: string) =>
  (
    await db.query<{ source: string; created: string; event: string; unknown: boolean; person: string }>(
      `SELECT l.source, to_char(l.created_at AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD HH24:MI') AS created,
              to_char(e.occurred_at AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD HH24:MI') AS event,
              l.contact_history_unknown AS unknown,
              to_char(p.created_at AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD HH24:MI') AS person
         FROM leads l JOIN lead_stage_events e ON e.lead_id = l.id AND e.sequence = 1
         JOIN persons p ON p.id = l.person_id
        WHERE l.id = $1`,
      [id],
    )
  )[0]!;

beforeAll(async () => {
  db = await createPgliteDb();
  await migrate(db, readMigrations(MIGRATIONS_DIR));
  sp = createSalesPipeline({
    uow: new PgUnitOfWork(db, uuidGenerator),
    clock,
    ids: uuidGenerator,
    platforms: { enabledProviders: () => ["meta"] },
    events: { publish: async () => {} },
    logger: silentLogger,
    undoWindowMs: 0,
  });
});
afterAll(() => db.close());

describe("fixCampaignSheetLeads", () => {
  it("nottaki form tarihini okur; geçersiz günü reddeder", () => {
    expect(formDayFromNotes(note("08.05.2026"))).toBe("2026-05-08");
    expect(formDayFromNotes(note("31.02.2026"))).toBeNull();
    expect(formDayFromNotes("Form tarihi yok")).toBeNull();
  });

  it("toplu aktarılan lead'in kaynağı ve tarihi düzelir; başkasına dokunmaz; tekrar çalışınca 0; geri alınır", async () => {
    const a = await lead("a@x.test", note("08.05.2026"));
    const b = await lead("b@x.test", note("02.12.2025"));
    const owned = await lead("c@x.test", note("08.05.2026"), { owner: "7" });
    const otherNote = await lead("d@x.test", "Telefonla aradı");
    const older = await lead("e@x.test", note("08.05.2026"), { at: new Date("2026-12-01T09:00:00Z") });

    const found = await findCampaignSheetLeads(db, SINCE);
    expect(found.map((x) => x.id).sort()).toEqual([a, b].sort());
    expect((await row(a)).source).toBe("manual"); // deneme yazmaz

    const r = await applyCampaignSheetFix(db, found, { now: NOW, createdBy: ADMIN.userId });
    expect(r).toMatchObject({ updated: 2, persons: 2 });
    expect(await row(a)).toEqual({
      source: "campaign_sheet",
      created: "2026-05-08 12:00",
      event: "2026-12-14 09:48", // aşama geçmişi yalnız eklemeli: olay tarihi değişmez
      unknown: true,
      person: "2026-05-08 12:00",
    });
    expect((await row(b)).created).toBe("2025-12-02 12:00");
    for (const id of [owned, otherNote, older]) expect((await row(id)).source).toBe("manual");
    expect(isLegacyImport({ source: "campaign_sheet", platformLeadId: null, extraAnswers: {} })).toBe(true);
    // Sahip ve aşama değişmez; lead listede yeni kaynakla süzülür.
    const listed = await sp.queries.list({ actor: ADMIN, source: ["campaign_sheet"], limit: 10 });
    expect(listed.map((l) => l.id).sort()).toEqual([a, b].sort());
    expect(listed.every((l) => l.assignedUserId === null && l.currentStage === "NEW")).toBe(true);

    expect(await findCampaignSheetLeads(db, SINCE)).toEqual([]);

    await restoreCheckpoint(db, r.checkpointId, ADMIN.userId, NOW);
    expect((await row(a)).source).toBe("manual");
    expect((await row(a)).created).toBe("2026-12-14 09:48");
  });

  it("form tarihi okunamayan aday varsa hiçbir şey yazmaz", async () => {
    const ok = await lead("f@x.test", note("08.05.2026"));
    await lead("g@x.test", `${CAMPAIGN_SHEET_NOTE_PREFIX} · tarihsiz`);
    const found = (await findCampaignSheetLeads(db, SINCE)).filter((c) => c.id !== undefined);
    await expect(applyCampaignSheetFix(db, found, { now: NOW, createdBy: ADMIN.userId })).rejects.toThrow(/okunamayan/);
    expect((await row(ok)).source).toBe("manual");
  });
});
