import type { Request, Response, Router } from "express";
import { RuleError, err, type Result } from "../../shared/kernel";
import type { Actor, SalesPipeline } from "../application";
import { isStageCode } from "../domain";
import type { BulkAssignBody, BulkStageBody, BulkStatusBody, BulkUndoBody } from "./dto";

/**
 * Toplu işlem (2026-12-22): Bugün ve Lead Listesi'nde seçilen lead'ler. Zorunluluklar tekli uçlardakiyle aynıdır:
 * Kaybedildi açıklaması ve temas kaydı satışçıya zorunlu, yönetici muaf. Görüntüleyici yazamaz (`read_only`).
 */
export interface BulkRouteDeps {
  pipeline: SalesPipeline;
  actor(req: Request, res: Response, write: boolean): Actor | undefined;
  send<T>(res: Response, result: Result<T, RuleError>): unknown;
}

export function registerBulkRoutes(r: Router, deps: BulkRouteDeps): void {
  const { pipeline, actor, send } = deps;

  r.post("/bulk/stage", async (req, res) => {
    const a = actor(req, res, true);
    if (!a) return;
    const b = (req.body ?? {}) as Partial<BulkStageBody>;
    if (!isStageCode(b.target)) {
      return send(res, err(new RuleError("stage.unknown", "Bilinmeyen aşama kodu.", { stage: b.target })));
    }
    send(
      res,
      await pipeline.bulk.changeStage({
        leadIds: b.leadIds,
        target: b.target,
        actor: a,
        lostReasonCode: typeof b.lostReasonCode === "string" ? b.lostReasonCode : null,
        lostNote: typeof b.lostNote === "string" ? b.lostNote : null,
        customerStatus: b.customerStatus,
        batchId: b.batchId,
        requireLostNote: !a.isAdmin,
        requireContact: !a.isAdmin,
      }),
    );
  });

  r.post("/bulk/status", async (req, res) => {
    const a = actor(req, res, true);
    if (!a) return;
    const b = (req.body ?? {}) as Partial<BulkStatusBody>;
    send(
      res,
      await pipeline.bulk.changeStatus({
        leadIds: b.leadIds,
        // Alan hiç gelmediyse boşaltma sayılmaz: `undefined` listede yok diye reddedilir.
        status: b.status,
        lost: {
          reasonCode: typeof b.lostReasonCode === "string" ? b.lostReasonCode : null,
          note: typeof b.lostNote === "string" ? b.lostNote : null,
        },
        actor: a,
        batchId: b.batchId,
      }),
    );
  });

  r.post("/bulk/undo", async (req, res) => {
    const a = actor(req, res, true);
    if (!a) return;
    const b = (req.body ?? {}) as Partial<BulkUndoBody>;
    const items = (Array.isArray(b.items) ? b.items : []).filter(
      (x) => typeof x?.leadId === "string" && (x.changeId === null || (typeof x.changeId === "string" && !!x.changeId)),
    );
    send(res, await pipeline.bulk.undo({ items, actor: a, batchId: b.batchId }));
  });

  r.post("/bulk/assign", async (req, res) => {
    const a = actor(req, res, true);
    if (!a) return;
    const b = (req.body ?? {}) as Partial<BulkAssignBody>;
    // Alan hiç gelmediyse havuza bırakma sayılmaz: hedef açıkça null ya da kullanıcı olmalı.
    if (b.toUserId !== null && (typeof b.toUserId !== "string" || !b.toUserId)) {
      return send(res, err(new RuleError("bulk.owner_required", "Lead'lerin verileceği kişiyi seçin.", {})));
    }
    send(res, await pipeline.bulk.assign({ leadIds: b.leadIds, toUserId: b.toUserId, actor: a, batchId: b.batchId }));
  });
}
