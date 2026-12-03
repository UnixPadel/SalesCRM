// Yanlış sütundaki lead'leri taşır (src/bootstrap/fixBoardMetrics.ts). Varsayılan deneme: yalnız okur.
//   npx tsx scripts/fix-board-metrics.ts            → deneme
//   npx tsx scripts/fix-board-metrics.ts --apply    → yazar, geri yükleme noktası açar (Yönetim > Teknik)
import "../server/env.mjs";
import { applyBoardMetrics, planBoardMetrics } from "../src/bootstrap/fixBoardMetrics";
import { openDatabase } from "../src/modules/shared/db";
import { loadConfig } from "../src/modules/shared/kernel";

const apply = process.argv.includes("--apply");
const config = loadConfig();
// Denemede oturum veritabanı tarafında da salt okunurdur (pg istemcisi PGOPTIONS okur).
if (!apply) process.env["PGOPTIONS"] = "-c default_transaction_read_only=on";
const db = await openDatabase(config, { migrate: false });
const counts = async () =>
  JSON.stringify(
    Object.fromEntries(
      (
        await db.query<{ s: string; n: number }>(
          "SELECT current_stage AS s, count(*)::int AS n FROM leads WHERE deleted_at IS NULL AND NOT is_test GROUP BY 1 ORDER BY 1",
        )
      ).map((r) => [r.s, r.n]),
    ),
  );
try {
  if (!apply && config.databaseUrl) {
    const ro = await db.query<{ v: string }>("SELECT current_setting('default_transaction_read_only') AS v");
    if (ro[0]?.v !== "on") throw new Error("Oturum salt okunur açılamadı; deneme durduruldu.");
  }
  const now = new Date();
  const plan = await planBoardMetrics(db, { now });
  console.log(`[pano] ${config.databaseUrl ? "Postgres" : "PGlite"} · ${await counts()}`);
  for (const m of plan.moves)
    console.log(
      `  ${m.id} ${m.from} → ${m.to} ${m.at.toISOString().slice(0, 10)}${m.contacts ? ` +${m.contacts.length} iletişim` : ""}`,
    );
  for (const o of plan.outcomes) console.log(`  ${o.id} Olumsuz → Dönüş bekleniyor ×${o.activityIds.length}`);
  for (const s of plan.skipped) console.log(`  ATLANDI ${s.id} ${s.kind} ${s.reason}: ${s.detail}`);
  console.log(
    `[pano] taşınacak ${plan.moves.length} · düzeltilecek kayıt ${plan.outcomes.flatMap((o) => o.activityIds).length} · atlanan ${plan.skipped.length}`,
  );
  if (apply && (plan.moves.length || plan.outcomes.length)) {
    const r = await applyBoardMetrics(db, plan, { now });
    console.log(
      `[pano] taşındı ${r.moved} · iletişim ${r.contacts} · kayıt düzeltme ${r.outcomes} · hata ${r.failed.length} · geri yükleme noktası ${r.checkpointId}`,
    );
    for (const f of r.failed) console.log(`  ${f.id} ${f.code}`);
    console.log(`[pano] sonra · ${await counts()}`);
  } else console.log("[pano] deneme: hiçbir şey yazılmadı");
} finally {
  await db.close();
}
