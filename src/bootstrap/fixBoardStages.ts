/**
 * Bir kerelik pano düzeltmesi (2026-12-02, ADR-0017): yeni kuraldan önce temas kurulmuş ama Yeni lead'de kalmış lead'ler
 * İletişim kuruldu'ya taşınır. Yalnız müşteri durumu boş ve temasında Olumsuz, Anlaşma ya da Teklif olmayanlar; ötekiler
 * insan kararıdır. Reklam sinyali ve bildirim üretmez, sahibi değiştirmez. Aşama tarihi ilk temas tarihidir.
 * Geri alma: `data_checkpoints` geri yükleme noktası. Kişisel veri yazdırılmaz.
 */
import type { Db } from "../modules/shared/db";
import { FixedClock, silentLogger, uuidGenerator, type Logger } from "../modules/shared/kernel";
import { createSalesPipeline } from "../modules/sales-pipeline/application";
import { PgUnitOfWork } from "../modules/sales-pipeline/infrastructure";
import { captureLeads, diffSnapshots, saveCheckpoint } from "./checkpoints";
import { IMPORT_ACTOR } from "./importExcel";

export interface StageFixCandidate {
  id: string;
  source: string;
  /** Aşamanın yazılacağı an: ilk temas, ama lead'in açılışından önce değil. */
  at: Date;
}

/** Yalnız okur. */
export async function findStageFixes(db: Db): Promise<StageFixCandidate[]> {
  const rows = await db.query<{ id: string; source: string; at: Date | string }>(
    `SELECT l.id, l.source, GREATEST(min(a.done_at), l.created_at) AS at
       FROM leads l JOIN activities a ON a.lead_id = l.id AND a.done_at IS NOT NULL
      WHERE l.current_stage = 'NEW' AND NOT l.is_test AND l.deleted_at IS NULL AND l.customer_status IS NULL
      GROUP BY l.id, l.source, l.created_at
     HAVING NOT bool_or(coalesce(a.outcome, '') IN ('negative', 'agreed', 'proposal_sent') OR a.type = 'proposal_sent')
      ORDER BY 3, 1`,
  );
  return rows.map((r) => ({ id: r.id, source: r.source, at: new Date(r.at) }));
}

export interface StageFixResult {
  moved: number;
  failed: { id: string; code: string }[];
  checkpointId: string;
}

/** Taşır ve geri yükleme noktası yazar. Yeniden çalışırsa taşınan lead artık aday değildir. */
export async function applyStageFixes(
  db: Db,
  candidates: readonly StageFixCandidate[],
  opts: { now: Date; logger?: Logger },
): Promise<StageFixResult> {
  const clock = new FixedClock(opts.now);
  const sp = createSalesPipeline({
    uow: new PgUnitOfWork(db, uuidGenerator),
    clock,
    ids: uuidGenerator,
    platforms: { enabledProviders: () => [] },
    events: { publish: async () => {} },
    logger: opts.logger ?? silentLogger,
    undoWindowMs: 0,
  });
  const ids = candidates.map((c) => c.id);
  const before = await captureLeads(db, ids);
  const out: StageFixResult = { moved: 0, failed: [], checkpointId: "" };
  let error: unknown = null;
  try {
    for (const c of candidates) {
      clock.set(c.at.getTime() <= opts.now.getTime() ? c.at : opts.now);
      const r = await sp.changeLeadStage.execute({ leadId: c.id, target: "CONTACTED", actor: IMPORT_ACTOR });
      if (r.ok) out.moved++;
      else out.failed.push({ id: c.id, code: r.error.code });
    }
  } catch (e) {
    error = e;
  }
  const cp = await saveCheckpoint(db, {
    label: "Pano düzeltmesi: temaslı Yeni lead → İletişim kuruldu",
    source: "excel_sync",
    createdBy: IMPORT_ACTOR.userId,
    createdAt: opts.now,
    leadIds: ids,
    ops: diffSnapshots(before, await captureLeads(db, ids)),
    extra: { moved: out.moved, ...(error ? { error: String((error as Error).message ?? error) } : {}) },
  });
  out.checkpointId = cp.id;
  if (error) throw Object.assign(new Error(`Yarıda kaldı; geri yükleme noktası ${cp.id}`), { cause: error });
  return out;
}
