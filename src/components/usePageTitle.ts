import { useEffect } from "react";
import { useLang } from "../i18n";

/** Tarayıcı sekmesinin başlığı: "Pano · Unixpadel". Ad verilmezse (giriş ekranı) programın adı yazar. */
export function usePageTitle(name: string | null) {
  const { t } = useLang();
  const title = name ? `${name} · Unixpadel` : `Unixpadel ${t("app.name")}`;
  useEffect(() => {
    document.title = title;
  }, [title]);
}
