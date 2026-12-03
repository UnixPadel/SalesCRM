import { lazy, type ComponentType } from "react";
import type { Route } from "../router";

/** Sayfa dosyası inemedi: yeni sürüm eski dosyayı sildi ya da bağlantı koptu (bkz. PageBoundary). */
export class PageLoadError extends Error {}

const load =
  <P>(imp: () => Promise<ComponentType<P>>) =>
  () =>
    imp().then(
      (c) => ({ default: c }),
      (e: unknown) => {
        throw new PageLoadError(String(e));
      },
    );

const list = load(() => import("../pipeline/list/LeadListPage").then((m) => m.LeadListPage));
const lead = load(() => import("../pipeline/LeadPage").then((m) => m.LeadPage));
const pipeline = load(() => import("../pipeline/KanbanPage").then((m) => m.KanbanPage));
const activities = load(() => import("../pipeline/ActivitiesPage").then((m) => m.ActivitiesPage));
const reports = load(() => import("../pipeline/ReportsPage").then((m) => m.ReportsPage));
const contacts = load(() => import("../pipeline/PeoplePage").then((m) => m.PeoplePage));
const admin = load(() => import("../pipeline/admin/AdminPage").then((m) => m.AdminPage));

/** Her sayfa ayrı dosyadır; ilk açılışta yalnız açılan sayfa iner. */
export const LeadListPage = lazy(list);
export const LeadPage = lazy(lead);
export const KanbanPage = lazy(pipeline);
export const ActivitiesPage = lazy(activities);
export const ReportsPage = lazy(reports);
export const PeoplePage = lazy(contacts);
export const AdminPage = lazy(admin);

const LOADERS: Record<Route, () => Promise<unknown>> = { list, lead, pipeline, activities, reports, contacts, admin };

/** Sayfaları önceden indirir; inemezse sayfa açılırken yeniden denenir. */
export function preloadPages(routes: readonly Route[]) {
  for (const r of routes) LOADERS[r]().catch(() => undefined);
}

/** Tarayıcı boşken çağırır; vazgeçme işlevi döner (Safari'de requestIdleCallback yok). */
export function whenIdle(run: () => void): () => void {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(run, { timeout: 4000 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(run, 2000);
  return () => clearTimeout(id);
}
