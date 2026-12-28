import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "./db";
import { MIGRATIONS_DIR } from "./open";
import { migrate, readMigrations } from "./migrate";
import { createPgliteDb } from "./pglite";

describe("migration koşucusu + Faz 1–2 şeması (PGlite)", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createPgliteDb();
  });
  afterAll(() => db.close());

  it("dosyaları sırayla uygular, ikinci çalıştırmada atlar", async () => {
    const files = readMigrations(MIGRATIONS_DIR);
    expect(files.map((f) => f.version)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31,
      32, 33, 34, 35, 36,
    ]);
    const first = await migrate(db, files);
    expect(first.applied).toEqual([
      "0001_faz1_core",
      "0002_faz1_seed",
      "0003_faz2_intake",
      "0004_faz2_seed",
      "0005_faz3_web_seed",
      "0006_faz4_meta_seed",
      "0007_faz4_outbox_finished_at",
      "0008_faz5_google_seed",
      "0009_faz6a_activities",
      "0010_faz6b_lead_fields",
      "0011_faz6d_organizations",
      "0012_faz7g_satis_takip",
      "0013_faz7_admin",
      "0014_web_pull_seed",
      "0015_meta_tr_form_fields",
      "0016_redact_tokens_in_errors",
      "0017_urun_listesi",
      "0018_lead_attachments",
      "0019_qualification_details",
      "0020_lead_currency",
      "0021_user_action_logs",
      "0022_data_checkpoints",
      "0023_notification_push",
      "0024_lead_soft_delete",
      "0025_st_customer_links",
      "0026_mailbox_sent_stats",
      "0027_action_log_immutable",
      "0028_lost_note_recorded_at",
      "0029_ntfy_channels",
      "0030_stage_names",
      "0031_stage_names_v2",
      "0032_attachment_thumb",
      "0033_lost_not_interested",
      "0034_user_vacations",
      "0035_source_campaign_sheet",
      "0036_waiting_proposal",
    ]);
    const second = await migrate(db, files);
    expect(second.applied).toEqual([]);
    expect(second.skipped).toHaveLength(36);
  });

  it("otuz tablo ve seed verisi var", async () => {
    const tables = (
      await db.query<{ table_name: string }>(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1",
      )
    ).map((r) => r.table_name);
    expect(tables).toEqual([
      "activities",
      "contact_logs",
      "data_checkpoint_rows",
      "data_checkpoints",
      "form_field_mappings",
      "inbound_webhook_events",
      "integration_settings",
      "lead_attachments",
      "lead_attribution",
      "lead_consents",
      "lead_stage_events",
      "leads",
      "lost_reasons",
      "mailbox_scan_state",
      "mailbox_sent_messages",
      "mailbox_sent_recipients",
      "ntfy_channels",
      "organizations",
      "outbound_conversion_events",
      "persons",
      "platform_stage_mappings",
      "products",
      "push_subscriptions",
      "schema_migrations",
      "st_customer_links",
      "stage_definitions",
      "territory_rules",
      "user_action_logs",
      "user_notifications",
      "user_vacations",
    ]);
    const stages = await db.query<{ code: string; is_terminal: boolean; name_tr: string; name_en: string }>(
      "SELECT code, is_terminal, name_tr, name_en FROM stage_definitions ORDER BY sort_order",
    );
    expect(stages.map((s) => s.code)).toEqual(["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL", "WON", "LOST"]);
    // Pano revizyonu (0030, son adlar 0031): kodlar aynı, adlar satış ekibinin dili.
    expect(stages.map((s) => s.name_tr)).toEqual([
      "Yeni lead",
      "İletişim kuruldu",
      "Üzerinde çalışılıyor",
      "Sıcak lead",
      "Kazanıldı",
      "Kaybedildi",
    ]);
    expect(stages.map((s) => s.name_en)).toEqual(["New lead", "Contacted", "Working on It", "Hot lead", "Won", "Lost"]);
    expect(stages.filter((s) => s.is_terminal).map((s) => s.code)).toEqual(["WON", "LOST"]);
    expect(await db.query("SELECT code FROM lost_reasons")).toHaveLength(8);
    expect(await db.query("SELECT * FROM territory_rules")).toHaveLength(0);
    expect(await db.query("SELECT id FROM form_field_mappings WHERE provider = 'meta'")).toHaveLength(24);
    expect(await db.query("SELECT id FROM form_field_mappings WHERE provider = 'google'")).toHaveLength(14);
    expect(await db.query("SELECT id FROM form_field_mappings WHERE provider = 'web'")).toHaveLength(19);
    expect(await db.query("SELECT key FROM integration_settings")).toHaveLength(9);
    expect(await db.query("SELECT id FROM platform_stage_mappings WHERE provider = 'meta' AND enabled")).toHaveLength(
      6,
    );
    expect(
      await db.query("SELECT id FROM platform_stage_mappings WHERE provider = 'google' AND NOT enabled"),
    ).toHaveLength(2);
    // Faz 6b: fırsat sütunları ve kort sayısı sınırı.
    const cols = (
      await db.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'leads' AND column_name IN ('court_count','court_model','expected_close_date') ORDER BY 1",
      )
    ).map((c) => c.column_name);
    expect(cols).toEqual(["court_count", "court_model", "expected_close_date"]);
  });

  it("UNIQUE(source, platform_lead_id) çift kaydı engeller", async () => {
    const person = "11111111-1111-4111-8111-111111111111";
    await db.query("INSERT INTO persons (id) VALUES ($1)", [person]);
    const ins = (id: string) =>
      db.query(
        "INSERT INTO leads (id, source, platform_lead_id, person_id, current_stage) VALUES ($1,'meta_form','123',$2,'NEW')",
        [id, person],
      );
    await ins("22222222-2222-4222-8222-222222222222");
    await expect(ins("33333333-3333-4333-8333-333333333333")).rejects.toThrow(/leads_platform_uq|duplicate/);
  });

  it("lead_stage_events yalnız eklemeli: silme ve alan değişikliği reddedilir, undone_at serbest", async () => {
    const lead = "22222222-2222-4222-8222-222222222222";
    const ev = "44444444-4444-4444-8444-444444444444";
    await db.query(
      "INSERT INTO lead_stage_events (id, lead_id, change_id, stage_code, occurred_at, sequence, origin) VALUES ($1,$2,$1,'NEW',now(),1,'system')",
      [ev, lead],
    );
    await expect(db.query("DELETE FROM lead_stage_events WHERE id = $1", [ev])).rejects.toThrow(/yalnız eklemeli/);
    await expect(db.query("UPDATE lead_stage_events SET stage_code = 'WON' WHERE id = $1", [ev])).rejects.toThrow(
      /yalnız eklemeli/,
    );
    await db.query("UPDATE lead_stage_events SET undone_at = now(), undone_by_user_id = 'u1' WHERE id = $1", [ev]);
    await expect(db.query("UPDATE lead_stage_events SET undone_at = NULL WHERE id = $1", [ev])).rejects.toThrow(
      /geri alınmış/,
    );
  });

  it("user_action_logs yalnız eklenir (0027): UPDATE, DELETE ve TRUNCATE reddedilir; satır aynen kalır", async () => {
    const id = "66666666-6666-4666-8666-666666666666";
    await db.query(
      `INSERT INTO user_action_logs (id, occurred_at, actor_user_id, action, target_type, target_label)
       VALUES ($1, now(), 'u1', 'territory.updated', 'territory', 'TR')`,
      [id],
    );
    await expect(db.query("UPDATE user_action_logs SET actor_user_id = 'u2' WHERE id = $1", [id])).rejects.toThrow(
      /yalnız eklenebilir/,
    );
    await expect(db.query("DELETE FROM user_action_logs WHERE id = $1", [id])).rejects.toThrow(/yalnız eklenebilir/);
    await expect(db.query("TRUNCATE user_action_logs")).rejects.toThrow(/yalnız eklenebilir/);
    const rows = await db.query<{ actor_user_id: string; result: string; target_label: string }>(
      "SELECT actor_user_id, result, target_label FROM user_action_logs WHERE id = $1",
      [id],
    );
    expect(rows).toEqual([{ actor_user_id: "u1", result: "ok", target_label: "TR" }]);
  });

  it("transaction: hata olunca hiçbir şey yazılmaz", async () => {
    const before = await db.query("SELECT id FROM persons");
    await expect(
      db.transaction(async (tx) => {
        await tx.query("INSERT INTO persons (id) VALUES ('55555555-5555-4555-8555-555555555555')");
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await db.query("SELECT id FROM persons")).toHaveLength(before.length);
  });
});
