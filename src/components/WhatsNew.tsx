import { useCallback, useEffect, useState } from "react";
import { localeOf, useLang } from "../i18n";
import { useCrm } from "../state/CrmContext";
import type { WhatsNewRelease } from "../whatsNew";
import { Button, Modal } from "./ui";

/** Bu tarayıcıda en son görülen notun kimliği. */
const SEEN_KEY = "unixcrm.whatsNewSeen";

const readSeen = (): string | null => {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
};
const markSeen = (latest: string | null) => {
  try {
    if (latest) localStorage.setItem(SEEN_KEY, latest);
  } catch {
    /* yalnız kolaylık: tarayıcı saklamıyorsa pencere bir sonraki açılışta yine çıkar */
  }
};

/**
 * Program açılışta: görülmemiş yeni not varsa pencere bir kez açılır. Menüden her zaman açılabilir. `manager`
 * (yönetici ya da görüntüleyici) yalnız yöneticilere yazılan notları da görür; satışçıda o notlar pencereyi açmaz.
 */
export function useWhatsNew(manager: boolean) {
  const { toast } = useCrm();
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [releases, setReleases] = useState<readonly WhatsNewRelease[] | null>(null);
  // Notlar ayrı dosyadır; ilk çizimden sonra iner.
  const load = useCallback(async () => {
    const { whatsNewFor } = await import("../whatsNew");
    const list = whatsNewFor(manager);
    setReleases(list);
    return list;
  }, [manager]);
  useEffect(() => {
    load().then(
      ([latest]) => {
        // Kimlikler sıralıdır: aynı tarayıcıda önce yönetici daha yeni bir notu gördüyse satışçıya eski not yeniden
        // açılmaz.
        const seen = readSeen();
        if (latest && (seen === null || seen < latest.id)) setOpen(true);
      },
      () => undefined,
    );
  }, [load]);
  return {
    open,
    releases,
    show: () => {
      setOpen(true);
      if (!releases)
        load().catch(() => {
          setOpen(false);
          toast(t("err.network"), { bad: true });
        });
    },
    close: () => {
      markSeen(releases?.[0]?.id ?? null);
      setOpen(false);
    },
  };
}

/** "Neler yeni" penceresi: en yeni güncelleme açık, öncekiler altta katlı. */
export function WhatsNewDialog({ releases, onClose }: { releases: readonly WhatsNewRelease[]; onClose: () => void }) {
  const { t, lang } = useLang();
  const day = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString(localeOf(lang), { day: "numeric", month: "long", year: "numeric" });
  const [latest, ...older] = releases;
  if (!latest) return null;
  return (
    <Modal
      title={t("whatsNew.title")}
      onClose={onClose}
      width={600}
      footer={
        <Button variant="pri" onClick={onClose}>
          {t("whatsNew.ok")}
        </Button>
      }
    >
      <div className="wn">
        <p className="wn-date">{day(latest.date)}</p>
        <ul className="wn-list">
          {latest.items[lang].map((x) => (
            <li key={x.title}>
              <b>{x.title}</b>
              <span>{x.text}</span>
            </li>
          ))}
        </ul>
        {older.length > 0 && (
          <details className="wn-older">
            <summary>{t("whatsNew.older")}</summary>
            {older.map((r) => (
              <section key={r.id}>
                <p className="wn-date">{day(r.date)}</p>
                <ul className="wn-list">
                  {r.items[lang].map((x) => (
                    <li key={x.title}>
                      <b>{x.title}</b>
                      <span>{x.text}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </details>
        )}
      </div>
    </Modal>
  );
}
