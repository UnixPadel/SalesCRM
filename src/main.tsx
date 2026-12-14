import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { AppBoundary } from "./components/AppBoundary";
import { LangProvider, savedLang } from "./i18n";
import { loadArabic } from "./i18n/dict";
import { CrmProvider } from "./state/CrmContext";
import "./fonts.css";
import "./styles.css";
import "./pipeline/pipeline.css";
import "./pipeline/tracking.css";
import "./pipeline/admin/admin.css";
import "./responsive.css";

function start() {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <AppBoundary>
        <LangProvider>
          <CrmProvider>
            <App />
          </CrmProvider>
        </LangProvider>
      </AppBoundary>
    </StrictMode>,
  );
}

// Arapça sözlük ilk çizimden önce iner; inemezse program İngilizce açılır.
if (savedLang() === "ar") loadArabic().then(start, start);
else start();
