import type { Request, Response, Router } from "express";
import type { RuleError } from "../../shared/kernel";
import type { Actor, SalesPipeline, VacationStatus } from "../application";
import type { VacationListDto, VacationStatusDto } from "./dto";

/**
 * Satışçı tatili (2026-12-10). `/vacation/me`: oturumdaki kişinin kendi tatili. `/vacations/:userId`: yönetici
 * başkasının tatilini açar / kapatır (use-case denetler). `GET /vacations`: bugün tatilde olanlar; adların yanındaki
 * "tatilde" etiketi için herkese açıktır (kimlik ve tarih dışında bilgi yok). Görüntüleyici değiştiremez.
 */
export interface VacationRouteDeps {
  pipeline: SalesPipeline;
  actor(req: Request, res: Response, write: boolean): Actor | undefined;
  sendError(res: Response, error: RuleError): Response;
}

const record = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const dto = (s: VacationStatus, released?: number): VacationStatusDto => ({
  userId: s.userId,
  active: s.active,
  endsOn: s.endsOn,
  startedAt: s.startedAt ? s.startedAt.toISOString() : null,
  setBy: s.setBy,
  openLeadCount: s.openLeadCount,
  ...(released === undefined ? {} : { released }),
});

export function registerVacationRoutes(r: Router, deps: VacationRouteDeps): void {
  const { pipeline } = deps;

  r.get("/vacations", async (req, res) => {
    if (!deps.actor(req, res, false)) return;
    const items = await pipeline.vacations.active();
    res.json(<VacationListDto>{
      items: items.map((v) => ({
        userId: v.userId,
        endsOn: v.endsOn,
        startedAt: v.startedAt.toISOString(),
        setBy: v.setBy,
      })),
    });
  });

  const status = async (req: Request, res: Response, userId: string | undefined) => {
    const a = deps.actor(req, res, false);
    if (!a) return;
    const result = await pipeline.vacations.status(a, userId);
    if (!result.ok) return deps.sendError(res, result.error);
    res.json(dto(result.value));
  };

  const start = async (req: Request, res: Response, userId: string | undefined) => {
    const a = deps.actor(req, res, true);
    if (!a) return;
    const body = record(req.body);
    const result = await pipeline.vacations.start({
      actor: a,
      userId,
      endsOn: body["endsOn"],
      releaseOpenLeads: body["releaseOpenLeads"] === true,
    });
    if (!result.ok) return deps.sendError(res, result.error);
    res.json(dto(result.value.status, result.value.released));
  };

  const end = async (req: Request, res: Response, userId: string | undefined) => {
    const a = deps.actor(req, res, true);
    if (!a) return;
    const result = await pipeline.vacations.end({ actor: a, userId });
    if (!result.ok) return deps.sendError(res, result.error);
    res.json(dto(result.value));
  };

  r.get("/vacation/me", (req, res) => status(req, res, undefined));
  r.put("/vacation/me", (req, res) => start(req, res, undefined));
  r.delete("/vacation/me", (req, res) => end(req, res, undefined));
  r.get("/vacations/:userId", (req, res) => status(req, res, String(req.params["userId"])));
  r.put("/vacations/:userId", (req, res) => start(req, res, String(req.params["userId"])));
  r.delete("/vacations/:userId", (req, res) => end(req, res, String(req.params["userId"])));
}
