// Kampanya form verisi Exceli'nden toplu açılan lead'lerin kaynağını ve tarihini düzeltir
// (src/bootstrap/fixCampaignSheetLeads.ts). Varsayılan deneme: yalnız okur.
//   npx tsx scripts/fix-campaign-sheet-leads.ts --since=2026-12-14 --expect=1864 --by=21            → deneme
//   npx tsx scripts/fix-campaign-sheet-leads.ts --since=2026-12-14 --expect=1864 --by=21 --apply    → yazar
// --expect: aday sayısı bu değilse durur. --by: geri yükleme noktasına yazılan kullanıcı kimliği.
import "../server/env.mjs";
import { applyCampaignSheetFix, findCampaignSheetLeads } from "../src/bootstrap/fixCampaignSheetLeads";
import { openDatabase } from "../src/modules/shared/db";
import { loadConfig } from "../src/modules/shared/kernel";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const apply = process.argv.includes("--apply");
const since = new Date(`${arg("since") ?? ""}T00:00:00Z`);
const expect = Number(arg("expect"));
const by = arg("by") ?? "";
if (Number.isNaN(since.getTime()) || !Number.isInteger(expect) || !by) {
  console.error("Kullanım: --since=YYYY-MM-DD --expect=<sayı> --by=<kullanıcı kimliği> [--apply]");
  process.exit(2);
}
const config = loadConfig();
// Denemede oturum veritabanı tarafında da salt okunurdur (pg istemcisi PGOPTIONS okur).
if (!apply) process.env["PGOPTIONS"] = "-c default_transaction_read_only=on";
const db = await openDatabase(config, { migrate: false });
try {
  if (!apply && config.databaseUrl) {
    const ro = await db.query<{ v: string }>("SELECT current_setting('default_transaction_read_only') AS v");
    if (ro[0]?.v !== "on") throw new Error("Oturum salt okunur açılamadı; deneme durduruldu.");
  }
  // Bir gün pay: aktarım günü yerel saatle UTC'den önce başlar.
  const found = await findCampaignSheetLeads(db, new Date(since.getTime() - 24 * 3600 * 1000));
  const months: Record<string, number> = {};
  let unreadable = 0;
  for (const c of found) {
    if (!c.formDay) unreadable++;
    else months[c.formDay.slice(0, 7)] = (months[c.formDay.slice(0, 7)] ?? 0) + 1;
  }
  const sorted = Object.fromEntries(Object.entries(months).sort(([a], [b]) => a.localeCompare(b)));
  console.log(`[kampanya-excel] ${config.databaseUrl ? "Postgres" : "PGlite"} · ${found.length} aday`);
  console.log(`[kampanya-excel] form ayı: ${JSON.stringify(sorted)} · tarihi okunamayan ${unreadable}`);
  if (found.length !== expect) throw new Error(`Aday sayısı ${found.length}, beklenen ${expect}; yazılmadı.`);
  if (apply) {
    const r = await applyCampaignSheetFix(db, found, { now: new Date(), createdBy: by });
    console.log(
      `[kampanya-excel] düzeltildi ${r.updated} lead · ${r.persons} kişi · geri yükleme noktası ${r.checkpointId}`,
    );
  } else console.log("[kampanya-excel] deneme: hiçbir şey yazılmadı");
} finally {
  await db.close();
}
