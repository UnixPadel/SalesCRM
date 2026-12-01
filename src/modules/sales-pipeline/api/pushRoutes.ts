import type { Request, Response, Router } from "express";
import type { RuleError } from "../../shared/kernel";
import type { Actor, NtfyChannels, PushSubscriptions } from "../application";
import type { NtfyStatusDto, PushConfigDto } from "./dto";

/**
 * Web Push abonelik uçları (2026-11-23). Herkes yalnız kendi tarayıcısını bağlar ve ayırır; abonelik veri
 * değişikliği sayılmaz (görüntüleyici de bildirim alabilir).
 */
export interface PushRouteDeps {
  push: PushSubscriptions;
  actor(req: Request, res: Response, write: boolean): Actor | undefined;
  sendError(res: Response, error: RuleError): Response;
}

const record = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

export function registerPushRoutes(r: Router, deps: PushRouteDeps): void {
  r.get("/push/config", (req, res) => {
    if (!deps.actor(req, res, false)) return;
    res.json(<PushConfigDto>deps.push.config());
  });

  r.post("/push/subscriptions", async (req, res) => {
    const a = deps.actor(req, res, false);
    if (!a) return;
    const body = record(req.body);
    const keys = record(body["keys"]);
    const result = await deps.push.subscribe({
      actor: a,
      endpoint: body["endpoint"],
      p256dh: keys["p256dh"],
      auth: keys["auth"],
      lang: body["lang"],
    });
    if (!result.ok) return deps.sendError(res, result.error);
    res.status(201).json(result.value);
  });

  r.post("/push/unsubscribe", async (req, res) => {
    const a = deps.actor(req, res, false);
    if (!a) return;
    await deps.push.unsubscribe(a, record(req.body)["endpoint"]);
    res.json({ ok: true });
  });
}

export interface NtfyRouteDeps {
  ntfy: NtfyChannels;
  actor(req: Request, res: Response, write: boolean): Actor | undefined;
  sendError(res: Response, error: RuleError): Response;
}

/**
 * Telefonda sesli acil uyarı (ntfy, 2026-12-01). Herkes yalnız kendi kanalını görür ve yönetir (oturumdaki kişi);
 * başkasının kanalını soran bir uç yoktur. Görüntüleyici de kullanabilir (veri değişikliği sayılmaz).
 */
export function registerNtfyRoutes(r: Router, deps: NtfyRouteDeps): void {
  r.get("/ntfy", async (req, res) => {
    const a = deps.actor(req, res, false);
    if (!a) return;
    res.json(<NtfyStatusDto>await deps.ntfy.status(a));
  });

  r.post("/ntfy", async (req, res) => {
    const a = deps.actor(req, res, false);
    if (!a) return;
    const result = await deps.ntfy.enable(a, record(req.body)["lang"]);
    if (!result.ok) return deps.sendError(res, result.error);
    res.json(<NtfyStatusDto>result.value);
  });

  r.post("/ntfy/regenerate", async (req, res) => {
    const a = deps.actor(req, res, false);
    if (!a) return;
    const result = await deps.ntfy.regenerate(a, record(req.body)["lang"]);
    if (!result.ok) return deps.sendError(res, result.error);
    res.json(<NtfyStatusDto>result.value);
  });

  r.delete("/ntfy", async (req, res) => {
    const a = deps.actor(req, res, false);
    if (!a) return;
    res.json(<NtfyStatusDto>await deps.ntfy.disable(a));
  });

  r.post("/ntfy/test", async (req, res) => {
    const a = deps.actor(req, res, false);
    if (!a) return;
    const result = await deps.ntfy.test(a);
    if (!result.ok) return deps.sendError(res, result.error);
    res.json(result.value);
  });
}
