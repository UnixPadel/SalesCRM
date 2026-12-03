/**
 * Bir kerelik düzeltme (2026-12-03, ADR-0017): müşteri durumu İlgisiz olup açık aşamada kalmış lead'ler Kaybedildi'ye
 * taşınır. Kazanılmış lead'e dokunmaz. Reklam sinyali ve bildirim üretmez, sahibi değiştirmez, açık işleri silmez.
 * Tarih son iletişim günüdür; lead'in açılışından ve son aşama değişikliğinden önce olamaz.
 * Geri alma: `data_checkpoints` geri yükleme noktası. Kişisel veri yazdırılmaz.
 */
import type { Db } from "../modules/shared/db";
import { FixedClock, silentLogger, uuidGenerator, type Logger } from "../modules/shared/kernel";
import { createSalesPipeline } from "../modules/sales-pipeline/application";
import { PgUnitOfWork } from "../modules/sales-pipeline/infrastructure";
import { captureLeads, diffSnapshots, saveCheckpoint } from "./checkpoints";
import { IMPORT_ACTOR } from "./importExcel";

/** Taşınan lead'in kayıp notu (kullanıcı kararı). */
export const NOT_INTERESTED_NOTE = "Müşteri durumu İlgisiz olduğu için otomatik taşındı.";

export interface NotInterestedCandidate {
  id: string;
  stage: string;
  /** Kaybedildi'nin yazılacağı an. */
  at: Date;
}

/** Yalnız okur. */
export async function findNotInterestedFixes(db: Db): Promise<NotInterestedCandidate[]> {
  const rows = await db.query<{ id: string; stage: string; at: Date | string }>(
    `SELECT l.id, l.current_stage AS stage,
            GREATEST(
              l.created_at,
              (SELECT max(a.done_at) FROM activities a WHERE a.lead_id = l.id),
              (SELECT max(e.occurred_at) FROM lead_stage_events e WHERE e.lead_id = l.id AND e.undone_at IS NULL)
            ) AS at
       FROM leads l
      WHERE l.customer_status = 'not_interested' AND l.current_stage NOT IN ('WON', 'LOST')
        AND NOT l.is_test AND l.deleted_at IS NULL
      ORDER BY 3, 1`,
  );
  return rows.map((r) => ({ id: r.id, stage: r.stage, at: new Date(r.at) }));
}

export interface NotInterestedResult {
  moved: number;
  failed: { id: string; code: string }[];
  checkpointId: string;
}

/** Taşır ve geri yükleme noktası yazar. Yeniden çalışırsa taşınan lead artık aday değildir. */
export async function applyNotInterestedFixes(
  db: Db,
  candidates: readonly NotInterestedCandidate[],
  opts: { now: Date; logger?: Logger },
): Promise<NotInterestedResult> {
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
  const out: NotInterestedResult = { moved: 0, failed: [], checkpointId: "" };
  let error: unknown = null;
  try {
    for (const c of candidates) {
      clock.set(c.at.getTime() <= opts.now.getTime() ? c.at : opts.now);
      const r = await sp.changeLeadStage.execute({
        leadId: c.id,
        target: "LOST",
        lostReasonCode: "not_interested",
        lostNote: NOT_INTERESTED_NOTE,
        noPlatformEvents: true,
        actor: IMPORT_ACTOR,
      });
      if (r.ok) out.moved++;
      else out.failed.push({ id: c.id, code: r.error.code });
    }
  } catch (e) {
    error = e;
  }
  const cp = await saveCheckpoint(db, {
    label: "Pano düzeltmesi: İlgisiz → Kaybedildi",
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
