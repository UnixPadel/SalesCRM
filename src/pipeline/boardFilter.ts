/**
 * Pano filtreleri (Faz 6b, kaynak Faz 7, hızlı çipler Faz 7g): sorumlu · ülke · kaynak · takipsiz · hiç ulaşılmamış ·
 * sıcak · uyarılı. Gerçek kaynak URL'dir (`#/pipeline?owner=me&country=TR&rotting=1&contact=never`), böylece bağlantı
 * paylaşılabilir; son kullanılan filtre tarayıcıda da hatırlanır ve panoya parametresiz girince uygulanır.
 */
export interface BoardFilter {
  /** "" hepsi · "me" ben · "pool" ortak havuz · kullanıcı kimliği */
  owner: string;
  /** ISO 3166-1 alpha-2 ya da "" */
  country: string;
  /** Lead kaynağı (`SOURCES`), virgüllü birden çok kaynak (ör. `LIVE_SOURCES`) ya da "" */
  source: string;
  rotting: boolean;
  /** Faz 7g: hiç ulaşılmamış (temas kaydı yok, eski kayıt değil). */
  never: boolean;
  /** Faz 7g: kurulumu 3 ay içinde, açık aşamada. */
  hot: boolean;
  /** Faz 7g: kontrol edilmemiş veri uyarısı (yalnız yönetici). */
  warning: boolean;
  /**
   * "Eskileri göster" (2026-12-01): eski Kazanıldı / Kaybedildi de gelir. Süzgeç değil görünüm
   * anahtarıdır: "N filtre" sayısına girmez, "Filtreleri temizle" onu kapatmaz; yine de hatırlanır.
   */
  old: boolean;
}

export const SOURCES = ["meta_form", "google_form", "web_form", "manual", "import", "campaign_sheet"] as const;
/** Eski form lead'leri ("Kampanya form verisi Exceli"): listede ve panoda tek düğmeyle ayrılır (2026-12-14). */
export const OLD_FORM_SOURCE = "campaign_sheet";
/** "Eski formlar hariç": geri kalan bütün kaynaklar; `source` parametresinin değeri. */
export const LIVE_SOURCES = SOURCES.filter((s) => s !== OLD_FORM_SOURCE).join(",");
export const EMPTY_FILTER: BoardFilter = {
  owner: "",
  country: "",
  source: "",
  rotting: false,
  never: false,
  hot: false,
  warning: false,
  old: false,
};
const STORAGE_KEY = "unixcrm.v2.boardFilter";

/** `source` parametresi → tanınan kaynaklar, hep aynı sırada (düğmenin basılı durumu metin eşitliğine bakar). */
const knownSources = (raw: string | null): string => {
  const asked = (raw ?? "").split(",").map((s) => s.trim());
  return SOURCES.filter((s) => asked.includes(s)).join(",");
};

/** Etkin filtre sayısı ("3 filtre · Filtreleri temizle"). */
export const filterCount = (f: BoardFilter) =>
  [f.owner, f.country, f.source, f.rotting, f.never, f.hot, f.warning].filter(Boolean).length;
/** Hatırlanacak bir şey yok: süzgeç yok ve "Eskileri göster" kapalı. */
export const isEmptyFilter = (f: BoardFilter) => filterCount(f) === 0 && !f.old;

export function filterFromParams(p: URLSearchParams): BoardFilter {
  const country = (p.get("country") ?? "").trim().toUpperCase();
  return {
    owner: (p.get("owner") ?? "").trim(),
    country: /^[A-Z]{2}$/.test(country) ? country : "",
    source: knownSources(p.get("source")),
    rotting: p.get("rotting") === "1",
    never: p.get("contact") === "never",
    hot: p.get("hot") === "1",
    warning: p.get("warning") === "1",
    old: p.get("old") === "1",
  };
}

export function filterToParams(f: BoardFilter): URLSearchParams {
  const p = new URLSearchParams();
  if (f.owner) p.set("owner", f.owner);
  if (f.country) p.set("country", f.country);
  if (f.source) p.set("source", f.source);
  if (f.rotting) p.set("rotting", "1");
  if (f.never) p.set("contact", "never");
  if (f.hot) p.set("hot", "1");
  if (f.warning) p.set("warning", "1");
  if (f.old) p.set("old", "1");
  return p;
}

/** URL'de filtre ya da `from` varsa hatırlanan uygulanmaz (görünüm anahtarları sayılmaz) [U-B1a]. */
export function hasFilterParams(p: URLSearchParams): boolean {
  return ["owner", "country", "source", "rotting", "contact", "hot", "warning", "old", "from"].some((k) => p.has(k));
}

export function rememberFilter(f: BoardFilter): void {
  try {
    if (isEmptyFilter(f)) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(f));
  } catch {
    /* özel pencere ya da depolama kapalı: hatırlamadan devam */
  }
}

export function recallFilter(): BoardFilter {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_FILTER;
    const v = JSON.parse(raw) as Partial<BoardFilter>;
    return filterFromParams(filterToParams({ ...EMPTY_FILTER, ...v }));
  } catch {
    return EMPTY_FILTER;
  }
}
