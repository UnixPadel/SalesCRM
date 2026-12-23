import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError, UNAUTHORIZED_EVENT } from "../data/api";
import type { User } from "../domain/types";
import { releasePush } from "../pipeline/push";

/**
 * Uygulama kabuğu durumu: oturum, tema, bildirim balonları. Veri artık burada değil; her sayfa kendi verisini
 * yeni pipeline API'sinden çeker (`src/pipeline`). Eski JSON deposu ve "snapshot" Faz 6d ile kaldırıldı.
 */

const THEME_KEY = "unixcrm.v2.theme";

export type Theme = "auto" | "light" | "dark";

export interface ToastAction {
  label: string;
  run: () => void;
}
interface Toast {
  id: number;
  msg: string;
  bad?: boolean;
  action?: ToastAction;
}

interface CrmCtx {
  /** Oturumdaki kişi; çıkışta null. `authChecked` ilk /me yanıtına kadar false. */
  user: User | null;
  authChecked: boolean;
  /** Başarıda null; hatada HTTP durumu (0 = ağ, -1 = bilinmeyen) ve sunucunun Türkçe mesajı. */
  login: (email: string, password: string) => Promise<{ status: number; message: string } | null>;
  logout: () => Promise<void>;
  /** Admin her şeyi görür ve yapar. */
  isAdmin: boolean;
  /** Görüntüleyici (muhasebe, fabrika, lojistik…) ve pazarlama bakar, değiştiremez. */
  isViewer: boolean;
  /** Pazarlama / ajans (CRM_MARKETING_USERS): salt okunur; Raporlar kapalı, Yönetim salt okunur. */
  isMarketing: boolean;
  theme: Theme;
  setTheme: (t: Theme) => void;
  toast: (msg: string, opts?: { bad?: boolean; action?: ToastAction }) => void;
}

/** Ekrandaki bildirimler ayrı bağlamdadır: bildirim çıkıp kapanınca `useCrm` kullanan her şey yeniden çizilmesin. */
interface ToastCtx {
  toasts: Toast[];
  dismissToast: (id: number) => void;
}

const Ctx = createContext<CrmCtx | null>(null);
const ToastsCtx = createContext<ToastCtx | null>(null);

const readPref = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const writePref = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* yalnız kişisel kolaylık */
  }
};

export function CrmProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  // Açık tema varsayılan: pano bir bakışta okunur, koyu yalnız istenirse.
  const [theme, setThemeState] = useState<Theme>(() => (readPref(THEME_KEY) as Theme | null) ?? "light");
  const seq = useRef(0);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "auto") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme);
  }, [theme]);

  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback<CrmCtx["toast"]>(
    (msg, opts = {}) => {
      const id = ++seq.current;
      setToasts((t) => [...t.slice(-2), { id, msg, ...opts }]);
      // Eylemli balon daha uzun kalır ki eyleme yetişilsin (WCAG 2.2.1).
      // Eylemli bildirim ("Geri al") en az 20 sn kalır (WCAG 2.2.1, Faz 7g iş emri §5.3).
      setTimeout(() => dismissToast(id), opts.action ? 20_000 : opts.bad ? 6000 : 3000);
    },
    [dismissToast],
  );

  // İlk yüklemede oturum kontrolü; sunucu 401 dediği anda çıkış.
  useEffect(() => {
    api<{ user: User }>("GET", "/api/auth/me")
      .then((r) => setUser(r.user))
      .catch(() => setUser(null))
      .finally(() => setAuthChecked(true));
    const out = () => setUser(null);
    window.addEventListener(UNAUTHORIZED_EVENT, out);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, out);
  }, []);

  const login = useCallback<CrmCtx["login"]>(async (email, password) => {
    try {
      const r = await api<{ user: User }>("POST", "/api/auth/login", { email, password });
      setUser(r.user);
      return null;
    } catch (e) {
      return e instanceof ApiError ? { status: e.status, message: e.message } : { status: -1, message: "" };
    }
  }, []);

  const logout = useCallback(async () => {
    // Oturum kapanmadan: bu tarayıcıya artık bu kişi adına anlık bildirim gitmesin.
    await releasePush();
    try {
      await api<void>("POST", "/api/auth/logout");
    } catch {
      /* zaten çıkmış */
    }
    setUser(null);
  }, []);

  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    writePref(THEME_KEY, t);
  }, []);

  const value = useMemo<CrmCtx>(
    () => ({
      user,
      authChecked,
      login,
      logout,
      isAdmin: user?.role === "admin",
      isViewer: user?.role === "viewer" || user?.role === "marketing",
      isMarketing: user?.role === "marketing",
      theme,
      setTheme,
      toast,
    }),
    [user, authChecked, login, logout, theme, setTheme, toast],
  );
  const shown = useMemo<ToastCtx>(() => ({ toasts, dismissToast }), [toasts, dismissToast]);
  return (
    <Ctx.Provider value={value}>
      <ToastsCtx.Provider value={shown}>{children}</ToastsCtx.Provider>
    </Ctx.Provider>
  );
}

export function useToasts() {
  const c = useContext(ToastsCtx);
  if (!c) throw new Error("useToasts must be used inside <CrmProvider>");
  return c;
}

export function useCrm() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCrm must be used inside <CrmProvider>");
  return c;
}
