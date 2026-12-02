/**
 * Ek görüntüleyicinin saf yardımcıları (2026-12-02): dosya türü seçimi, metin çözme, CSV tablosu, yakınlaştırma ve ekler
 * arası geçiş hesabı. React ve DOM içermez.
 */
export const extensionOf = (name: string): string => {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i + 1).toLowerCase();
};

export type ViewerKind = "image" | "heic" | "pdf" | "text" | "csv" | "xlsx" | "docx" | "none";

const KINDS: Readonly<Record<string, ViewerKind>> = {
  jpg: "image",
  jpeg: "image",
  png: "image",
  gif: "image",
  webp: "image",
  heic: "heic",
  pdf: "pdf",
  txt: "text",
  csv: "csv",
  xlsx: "xlsx",
  docx: "docx",
};

/** Dosya pencerede nasıl gösterilir. Uzantıya bakar: sunucu da içerik türünü uzantıdan belirler. */
export const viewerKind = (fileName: string): ViewerKind => KINDS[extensionOf(fileName)] ?? "none";

/** Önce UTF-8; geçersizse Windows-1254 (Excel'in Türkçe Windows'ta yazdığı CSV). */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1254").decode(bytes);
  }
}

/** PDF imzası ("%PDF-") ilk 1024 baytta olmalı (okuyucular da böyle arar). */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const sign = [0x25, 0x50, 0x44, 0x46, 0x2d];
  for (let i = 0; i < Math.min(bytes.length, 1024); i++) {
    if (sign.every((b, k) => bytes[i + k] === b)) return true;
  }
  return false;
}

/* ---------------- tablo ---------------- */

export const TABLE_MAX_ROWS = 1000;
export const TABLE_MAX_COLS = 50;
/** Düz metinde gösterilen en çok karakter. */
export const TEXT_MAX_CHARS = 1024 * 1024;

export interface TableRow {
  n: number;
  cells: string[];
}

/** İlk satırda, tırnak dışında en çok geçen ayırıcı: virgül, noktalı virgül ya da sekme. */
function separatorOf(text: string): string {
  const count = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (ch === "\n" || ch === "\r") break;
    else if (ch === "," || ch === ";" || ch === "\t") count[ch]++;
  }
  if (count[";"] > count[","] && count[";"] >= count["\t"]) return ";";
  return count["\t"] > count[","] ? "\t" : ",";
}

/** CSV → satırlar (RFC 4180: tırnak içinde ayırıcı ve satır sonu olabilir). Boş satırlar atlanır. */
export function parseCsvTable(raw: string): TableRow[] {
  const text = raw.replace(/^\uFEFF/, "");
  const sep = separatorOf(text);
  const rows: TableRow[] = [];
  let cells: string[] = [];
  let cur = "";
  let quoted = false;
  let n = 1;
  const endRow = () => {
    cells.push(cur);
    cur = "";
    if (cells.some((c) => c.trim() !== "")) rows.push({ n, cells });
    cells = [];
    n++;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"' && cur === "") quoted = true;
    else if (ch === sep) {
      cells.push(cur);
      cur = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cur += ch;
  }
  if (cur !== "" || cells.length) endRow();
  return rows;
}

export interface TableCut {
  rows: TableRow[];
  /** Sınır aşıldığı için satır ya da sütun gösterilmedi. */
  truncated: boolean;
}

/** Tabloyu ekranda rahat çizilecek boyuta keser; kısa satırlar aynı genişliğe getirilir. */
export function cutTable(rows: readonly TableRow[]): TableCut {
  const width = rows.reduce((w, r) => Math.max(w, r.cells.length), 0);
  const cols = Math.min(width, TABLE_MAX_COLS);
  return {
    rows: rows
      .slice(0, TABLE_MAX_ROWS)
      .map((r) => ({ n: r.n, cells: Array.from({ length: cols }, (_, i) => r.cells[i] ?? "") })),
    truncated: rows.length > TABLE_MAX_ROWS || width > TABLE_MAX_COLS,
  };
}

/* ---------------- yakınlaştırma ---------------- */

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 8;

/** `scale` 1 = ekrana sığan boy; `x`, `y` merkezden kayma (px). */
export interface View {
  scale: number;
  x: number;
  y: number;
}
export const FIT: View = { scale: 1, x: 0, y: 0 };

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Ekrana sığan resim boyu; küçük resim büyütülmez. `turns`: çeyrek dönüş sayısı. */
export function fitSize(nw: number, nh: number, cw: number, ch: number, turns: number) {
  if (!nw || !nh || !cw || !ch) return { w: 0, h: 0, ratio: 0 };
  const side = turns % 2 !== 0;
  const ratio = Math.min(1, cw / (side ? nh : nw), ch / (side ? nw : nh));
  return { w: nw * ratio, h: nh * ratio, ratio };
}

/** Resim görüş alanından kaçmaz: kayma, taşan kısmın yarısını geçemez. `w`, `h` ekranda görünen yöndeki boydur. */
export function clampView(v: View, w: number, h: number, cw: number, ch: number): View {
  const mx = Math.max(0, (w * v.scale - cw) / 2);
  const my = Math.max(0, (h * v.scale - ch) / 2);
  return { scale: v.scale, x: mx && clamp(v.x, -mx, mx), y: my && clamp(v.y, -my, my) };
}

/** (px, py) noktası (merkeze göre) yerinde kalacak şekilde yakınlaştırır. */
export function zoomAt(v: View, factor: number, px = 0, py = 0): View {
  const scale = clamp(v.scale * factor, ZOOM_MIN, ZOOM_MAX);
  const k = scale / v.scale;
  return { scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
}

/* ---------------- ekler arası geçiş ---------------- */

/** Sonraki ya da önceki ekin sırası; uçlarda yerinde kalır. */
export const step = (index: number, by: 1 | -1, count: number): number => clamp(index + by, 0, Math.max(0, count - 1));

/** Parmak kaydırması: yatay ve yeterince uzunsa yön (sola kaydırma = sonraki; sağdan sola dilde tersi), değilse 0. */
export function swipeDir(dx: number, dy: number, rtl: boolean): 1 | -1 | 0 {
  if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx < 0 !== rtl ? 1 : -1;
}
