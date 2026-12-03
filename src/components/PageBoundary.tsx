import { Component, type ReactNode } from "react";
import { useLang } from "../i18n";
import { PageLoadError } from "../pages/lazyPages";
import { Button, Empty } from "./ui";

/**
 * Sayfa dosyası inemezse (yeni sürüm yayınlanmış, eski sekme açık kalmış) uyarı ve "Sayfayı yenile" düğmesi gösterir.
 * Kendiliğinden yenilemez: açık bir form silinmesin. Başka hatalara karışmaz.
 */
export class PageBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  override state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  override render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    if (!(error instanceof PageLoadError)) throw error;
    return <PageUnavailable />;
  }
}

function PageUnavailable() {
  const { t } = useLang();
  return (
    <section className="pl-page" role="alert">
      <Empty title={t("page.stale.title")}>
        <p>{t("page.stale.body")}</p>
        <Button variant="pri" icon="refresh" onClick={() => location.reload()}>
          {t("page.stale.reload")}
        </Button>
      </Empty>
    </section>
  );
}
