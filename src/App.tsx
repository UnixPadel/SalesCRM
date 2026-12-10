import { Suspense, useEffect, useRef, useState } from "react";
import { Header } from "./components/Header";
import { PageBoundary } from "./components/PageBoundary";
import { Toasts } from "./components/Toasts";
import { Empty, Skeleton } from "./components/ui";
import { usePageTitle } from "./components/usePageTitle";
import { useLang } from "./i18n";
import { LoginPage } from "./pages/LoginPage";
import {
  ActivitiesPage,
  AdminPage,
  KanbanPage,
  LeadListPage,
  LeadPage,
  PeoplePage,
  preloadPages,
  ReportsPage,
  whenIdle,
} from "./pages/lazyPages";
import { NewLeadDialog } from "./pipeline/NewLeadDialog";
import { VacationDialog } from "./pipeline/VacationDialog";
import { VacationStrip } from "./pipeline/VacationStrip";
import { homeRoute, parseHash, ROUTES, type Route } from "./router";
import { useCrm } from "./state/CrmContext";

// Açılacak sayfa, oturum denetimi sürerken inmeye başlar.
if (location.hash.replace(/^#\/?/, "")) preloadPages([parseHash().route]);

const PAGE_NAME: Record<Exclude<Route, "lead">, string> = {
  list: "nav.list",
  pipeline: "nav.board",
  activities: "nav.today",
  reports: "nav.reports",
  contacts: "nav.contacts",
  admin: "nav.admin",
};

/**
 * Yönlendirme. Bütün sayfalar yeni satış pipeline'ından (Postgres) gelir: Gelen kutusu, lead detayı, Pano,
 * Bugün, Kişiler ve kuruluşlar, Raporlar. Eski JSON panosu ve sayfaları Faz 6d ile kaldırıldı.
 */
export default function App() {
  const { authChecked, user, isMarketing } = useCrm();
  const { t } = useLang();
  const [{ route, q, id, params }, setLoc] = useState(parseHash);
  const [newLead, setNewLead] = useState(false);
  const [vacation, setVacation] = useState(false);
  /** Tatilde açık lead'ler havuza bırakılınca açık sayfa yeniden yüklensin. */
  const [pageRev, setPageRev] = useState(0);
  const [leadName, setLeadName] = useState<string | null>(null);
  const [moved, setMoved] = useState(false);

  useEffect(() => {
    const on = () => setLoc(parseHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  // Adressiz açılış (yer imi, ilk giriş) rolün açılış sayfasına gider; geçmişe kayıt eklemez.
  const role = user?.role;
  const place = `${route}/${id}`;
  const lastPlace = useRef(place);
  useEffect(() => {
    if (!role || location.hash.replace(/^#\/?/, "")) return;
    lastPlace.current = `${homeRoute(role)}/`; // açılış: odak taşınmaz
    history.replaceState(null, "", `#/${homeRoute(role)}`);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }, [role]);

  // Sayfa değişince klavye odağı içeriğe geçer ve sayfa adı okunur. İlk açılışta, süzgeç değişince ve pencere açıkken
  // odak yerinde kalır.
  useEffect(() => {
    if (lastPlace.current === place) return;
    lastPlace.current = place;
    setMoved(true);
    if (!document.querySelector("dialog[open]")) document.getElementById("main")?.focus({ preventScroll: true });
  }, [place]);
  // Öbür sayfalar boş anda iner; menüden geçerken beklenmez.
  useEffect(() => (role ? whenIdle(() => preloadPages(ROUTES)) : undefined), [role]);

  const pageName = route === "lead" ? leadName : t(PAGE_NAME[route]);
  usePageTitle(user ? (pageName ?? t("nav.list")) : null);

  if (!authChecked) {
    return (
      <div className="login" aria-busy="true" aria-label={t("login.checking")}>
        <div className="login-card">
          <Skeleton h={28} w={180} />
          <Skeleton h={44} />
          <Skeleton h={44} />
        </div>
      </div>
    );
  }
  if (!user) return <LoginPage />;

  return (
    <div className="shell">
      {/* Klavye kullanıcısı menüyü atlayıp içeriğe geçer. Adres #/... yönlendirmesi olduğu için href'e değil odağa gider. */}
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        {t("a11y.skipToContent")}
      </a>
      <div className="sr-only" role="status">
        {moved ? pageName : ""}
      </div>
      <Header route={route} onNewLead={() => setNewLead(true)} onVacation={() => setVacation(true)} />
      <VacationStrip onEdit={() => setVacation(true)} />
      <main className="page" id="main" tabIndex={-1}>
        <PageBoundary key={`${route}:${pageRev}`}>
          <Suspense
            fallback={
              <div className="pl-page" aria-busy="true">
                <Skeleton h={40} w={320} />
                <Skeleton h={200} />
              </div>
            }
          >
            {route === "list" ? (
              <LeadListPage params={params} />
            ) : route === "lead" ? (
              <LeadPage id={id} key={id} onName={setLeadName} />
            ) : route === "pipeline" ? (
              <KanbanPage params={params} />
            ) : route === "activities" ? (
              <ActivitiesPage params={params} />
            ) : route === "reports" ? (
              isMarketing ? (
                <section className="pl-page">
                  <Empty title={t("reports.denied.title")}>{t("reports.denied.body")}</Empty>
                </section>
              ) : (
                <ReportsPage params={params} />
              )
            ) : route === "admin" ? (
              <AdminPage params={params} />
            ) : (
              <PeoplePage initialQuery={q} key={q} />
            )}
          </Suspense>
        </PageBoundary>
      </main>

      {newLead && <NewLeadDialog onClose={() => setNewLead(false)} />}
      {vacation && (
        <VacationDialog
          onClose={() => setVacation(false)}
          onDone={(released) => released > 0 && setPageRev((n) => n + 1)}
        />
      )}

      <Toasts />
    </div>
  );
}
