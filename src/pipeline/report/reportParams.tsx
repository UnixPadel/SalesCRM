import { createContext, useContext } from "react";

/**
 * Raporların süzgeçleri adrestedir (`#/reports?tab=team&period=month`): Geri tuşunda kaybolmaz, bağlantı paylaşılınca
 * aynı görünüm açılır. Dönem sekmeler arasında ortaktır; diğer süzgeçler (kaynak, sorumlu…) sekmeye özeldir.
 */
export const SHARED_KEYS = ["period", "from", "to"] as const;

export interface ReportParams {
  params: URLSearchParams;
  /** Verilen anahtarları adrese yazar; null ya da boş metin anahtarı siler. Geçmişe kayıt eklemez. */
  patch: (changes: Record<string, string | null>) => void;
  /** Şu anki rapor adresinin sorgusu: lead listesi "Rapora dön" bağlantısında kullanır. */
  query: string;
}

export const ReportParamsCtx = createContext<ReportParams>({
  params: new URLSearchParams(),
  patch: () => undefined,
  query: "",
});
export const useReportParams = () => useContext(ReportParamsCtx);
