import { useEffect, useState } from "react";

/** Ekin kaynağı: sunucudaki içerik adresi ya da henüz yüklenmemiş yerel dosya. */
export type ViewerSource = { url: string } | { file: File };

export type Loaded<T> = { state: "loading" } | { state: "error" } | { state: "ready"; value: T };

/**
 * Dosyayı alır ve `read` ile işler. Pencere kapanınca ya da başka eke geçince istek iptal edilir. `read` sabit (modül
 * düzeyinde) bir işlev olmalı; bileşen her ek için yeniden kurulur (`key`), bu yüzden durum sıfırlanmaz.
 */
export function useBlob<T>(source: ViewerSource, read: (blob: Blob) => Promise<T>): Loaded<T> {
  const [loaded, setLoaded] = useState<Loaded<T>>({ state: "loading" });
  // Bağımlılık kaynağın kendisi değil içeriğidir: sayfa yeniden çizilince dosya bir daha indirilmez.
  const url = "url" in source ? source.url : null;
  const file = "file" in source ? source.file : null;
  useEffect(() => {
    const stop = new AbortController();
    const get = async (): Promise<Blob> => {
      if (file) return file;
      const res = await fetch(url ?? "", { credentials: "same-origin", signal: stop.signal });
      if (!res.ok) throw new Error(String(res.status));
      return res.blob();
    };
    get()
      .then(read)
      .then((value) => !stop.signal.aborted && setLoaded({ state: "ready", value }))
      .catch(() => !stop.signal.aborted && setLoaded({ state: "error" }));
    return () => stop.abort();
  }, [url, file, read]);
  return loaded;
}

/** Yerel dosya ya da blob için geçici adres; kapanışta bırakılır. */
export function useObjectUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return;
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}
