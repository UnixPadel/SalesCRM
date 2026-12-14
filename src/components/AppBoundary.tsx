import { Component, type ReactNode } from "react";
import { savedLang } from "../i18n";
import { translate } from "../i18n/dict";
import { Button } from "./ui";

/**
 * En dış hata sınırı: yakalanmayan bir çizim hatasında React bütün sayfayı siler ve ekran boş kalır; bunun yerine
 * uyarı ve "Sayfayı yenile" düğmesi gösterir. Bilinen neden: sayfayı değiştiren tarayıcı çevirisi ya da eklentisi.
 * Dil sağlayıcısının dışında durur (o da hata verebilir); dili doğrudan tarayıcıdaki seçimden okur.
 */
export class AppBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    const lang = savedLang();
    return (
      <div className="login" role="alert">
        <div className="login-card">
          <h1 className="no-cap">{translate(lang, "app.crash.title")}</h1>
          <p>{translate(lang, "app.crash.body")}</p>
          <Button variant="pri" size="lg" icon="refresh" onClick={() => location.reload()}>
            {translate(lang, "page.stale.reload")}
          </Button>
        </div>
      </div>
    );
  }
}
