// Pano düzeltmesi (src/bootstrap/fixBoardStages.ts). Varsayılan deneme: yalnız okur, lead numaralarını basar.
//   npx tsx scripts/fix-board-stages.ts            → deneme
//   npx tsx scripts/fix-board-stages.ts --apply    → yazar, geri yükleme noktası açar (Yönetim > Teknik)
import "../server/env.mjs";
import { applyStageFixes, findStageFixes } from "../src/bootstrap/fixBoardStages";
import { openDatabase } from "../src/modules/shared/db";
import { loadConfig } from "../src/modules/shared/kernel";

const apply = process.argv.includes("--apply");
const config = loadConfig();
// Denemede oturum veritabanı tarafında da salt okunurdur (pg istemcisi PGOPTIONS okur).
if (!apply) process.env["PGOPTIONS"] = "-c default_transaction_read_only=on";
const db = await openDatabase(config, { migrate: false });
try {
  if (!apply && config.databaseUrl) {
    const ro = await db.query<{ v: string }>("SELECT current_setting('default_transaction_read_only') AS v");
    if (ro[0]?.v !== "on") throw new Error("Oturum salt okunur açılamadı; deneme durduruldu.");
  }
  const found = await findStageFixes(db);
  const by: Record<string, number> = {};
  for (const c of found) by[c.source] = (by[c.source] ?? 0) + 1;
  console.log(`[pano] ${config.databaseUrl ? "Postgres" : "PGlite"} · ${found.length} lead · ${JSON.stringify(by)}`);
  console.log(found.map((c) => `${c.id.slice(0, 8)} ${c.at.toISOString().slice(0, 10)}`).join("\n"));
  if (apply && found.length) {
    const r = await applyStageFixes(db, found, { now: new Date() });
    console.log(`[pano] taşındı ${r.moved} · hata ${r.failed.length} · geri yükleme noktası ${r.checkpointId}`);
    for (const f of r.failed) console.log(`  ${f.id.slice(0, 8)} ${f.code}`);
  } else console.log(`[pano] ${apply ? "taşınacak lead yok" : "deneme"}: hiçbir şey yazılmadı`);
} finally {
  await db.close();
}
