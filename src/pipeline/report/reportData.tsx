import { useEffect, useState, type ReactNode } from "react";
import { Button, Empty } from "../../components/ui";
import { useLang } from "../../i18n";
import { useErrorText } from "../hooks";

export interface ReportData<T> {
  /** Son başarılı yanıt; yenisi gelirken eskisi durur (soluk çizilir). */
  report: T | null;
  error: unknown;
  loading: boolean;
  reload: () => void;
}

/**
 * Rapor isteği: süzgeç metni (`query`) değişince yeniden okur, geç gelen eski yanıtı atar. `query` null ise (ör. ters
 * tarih aralığı) istek atılmaz. `load` modül düzeyinde sabit bir fonksiyon olmalı.
 */
export function useReportData<T>(query: string | null, load: (q: URLSearchParams) => Promise<T>): ReportData<T> {
  const [tick, setTick] = useState(0);
  const key = query === null ? null : `${tick}|${query}`;
  const [state, setState] = useState<{ report: T | null; error: unknown; key: string | null }>({
    report: null,
    error: null,
    key: null,
  });
  useEffect(() => {
    if (query === null || key === null) return;
    let alive = true;
    load(new URLSearchParams(query))
      .then((report) => alive && setState({ report, error: null, key }))
      .catch((error: unknown) => alive && setState((s) => ({ ...s, error, key })));
    return () => {
      alive = false;
    };
  }, [key, query, load]);
  const settled = state.key === key;
  return {
    report: state.report,
    error: settled ? state.error : null,
    loading: key !== null && !settled,
    reload: () => setTick((n) => n + 1),
  };
}

/** Süzgeç satırı: her durumda ekranda kalır (hata, yükleme, ters tarih); yanında yükleniyor yazısı. */
export function FilterRow({ children, loading }: { children: ReactNode; loading: boolean }) {
  const { t } = useLang();
  return (
    <div className="sr-filters">
      {children}
      <span className="sr-status" role="status">
        {loading ? t("common.loading") : ""}
      </span>
    </div>
  );
}

/**
 * Raporun gövdesi ya da onun yerine geçen durum: hata (nedeni ve yeniden dene), ilk yükleme iskeleti. Süzgeç
 * değişip yeni sayılar gelirken eski sayılar soluk kalır.
 */
export function ReportGate<T>({
  data,
  invalid = false,
  skeleton,
  children,
}: {
  data: ReportData<T>;
  /** Süzgeç hatası (ör. ters tarih): sayı gösterilmez; nedeni süzgeç satırında yazar. */
  invalid?: boolean;
  skeleton: ReactNode;
  children: ReactNode;
}) {
  const { t } = useLang();
  const errText = useErrorText();
  if (invalid) return null;
  if (data.error)
    return (
      <div role="alert">
        <Empty title={t("reports.summary.loadError")} level={2}>
          {errText(data.error)}{" "}
          <Button icon="refresh" onClick={data.reload}>
            {t("common.retry")}
          </Button>
        </Empty>
      </div>
    );
  if (!data.report)
    return (
      <div className="sr-body" aria-busy="true">
        {skeleton}
      </div>
    );
  return (
    <div className={"sr-body" + (data.loading ? " is-stale" : "")} aria-busy={data.loading}>
      {children}
    </div>
  );
}
