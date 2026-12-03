import { setCountryLang } from "../domain/constants";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { arabicReady, loadArabic, translate, type TKey } from "./dict";
import { dirOf, isLang, setActiveLang, type Lang } from "./lang";
import { watchTurkishTitleCase } from "./turkishTitleCase";

/** Arayüz dili: sağlayıcı ve `useLang`. Sözlük ve çeviri `./dict` içinde (React'siz; testler oradan okur). */
export { DICT, refName, translate, type TKey } from "./dict";
export { LANGS, dirOf, localeOf, type Lang } from "./lang";

const LANG_KEY = "unixcrm.v2.lang";

/** Bu tarayıcıda seçilmiş dil. */
export function savedLang(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    return isLang(saved) ? saved : "tr";
  } catch {
    return "tr";
  }
}

interface LangCtx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: TKey | string, vars?: Record<string, string | number>) => string;
}
const Ctx = createContext<LangCtx | null>(null);

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const saved = savedLang();
    // Arapça sözlük inemediyse (bkz. main.tsx) program İngilizce açılır; seçim saklı kalır.
    return saved === "ar" && !arabicReady() ? "en" : saved;
  });
  const wanted = useRef(lang);
  const setLang = useCallback((l: Lang) => {
    wanted.current = l;
    if (l === "ar" && !arabicReady()) {
      // İnerken dil yeniden değiştirildiyse son seçim geçerlidir.
      loadArabic().then(
        () => wanted.current === "ar" && setLangState("ar"),
        () => wanted.current === "ar" && setLangState("en"),
      );
    } else setLangState(l);
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      /* per-viewer convenience only */
    }
  }, []);
  // Ülke adları ve biçimleyiciler de dili izler; çocuklar çizilmeden önce bildirilir.
  setCountryLang(lang);
  setActiveLang(lang);
  // Belge dili, yazı yönü (Arapça sağdan sola); ilk açılışta da uygulanır.
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dirOf(lang);
  }, [lang]);
  // Başlık büyütmesi Türkçede "i"yi "I" yapmasın (bkz. turkishTitleCase.ts).
  useEffect(() => (lang === "tr" ? watchTurkishTitleCase() : undefined), [lang]);
  const t = useCallback<LangCtx["t"]>((key, vars) => translate(lang, key, vars), [lang]);
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLang(): LangCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useLang needs LangProvider");
  return c;
}
