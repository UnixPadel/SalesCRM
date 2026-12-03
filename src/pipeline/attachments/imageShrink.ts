import { extensionOf } from "./viewerKind";

/**
 * Görselleri yüklemeden önce tarayıcıda küçültür (2026-12-03): sunucuya daha az veri gider ve daha azı saklanır. Listede
 * gösterilecek küçük kopyayı da üretir. Bir şey ters giderse dosya olduğu gibi yüklenir; yükleme bu yüzden durmaz.
 */

/** Kısa kenarın üst sınırı. Uzun kenara sınır yok: kaydırmalı uzun ekran görüntüsünde yazı okunur kalmalı. */
export const SHORT_EDGE_MAX = 1600;
/** Bundan büyük sonuç (piksel) bazı telefonlarda çizilemez; dosya olduğu gibi kalır. */
export const PIXELS_MAX = 16_000_000;
/** Listedeki küçük kopyanın kenarı (40 piksellik kutu, sık pikselli ekranlar için payla). */
export const THUMB_EDGE = 160;
/** Yeni dosya en az %10 küçük değilse özgün dosya kalır. */
const GAIN = 0.9;

const SHRINKABLE = ["jpg", "jpeg", "png", "webp", "heic"];

/** Küçültülmüş ölçü; küçültmek gerekmiyorsa aynısı. */
export function targetSize(w: number, h: number): { w: number; h: number } {
  const scale = Math.min(1, SHORT_EDGE_MAX / Math.min(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

/** Ad kalır, uzantı yeni türe göre değişir (sunucu türü uzantıdan belirler). */
export function shrunkName(name: string, mime: string): string {
  const ext = extensionOf(name);
  const base = ext ? name.slice(0, -(ext.length + 1)) : name;
  return `${base}.${mime === "image/webp" ? "webp" : "jpg"}`;
}

/** Yeni dosya kullanılsın mı. HEIC çoğu tarayıcıda açılmadığı için çevrilmişi her zaman yeğdir. */
export const worthIt = (name: string, before: number, after: number): boolean =>
  after > 0 && (extensionOf(name) === "heic" || after <= before * GAIN);

/** Hareketli WebP: küçültülürse yalnız ilk karesi kalırdı (VP8X başlığında hareket biti). */
export const isAnimatedWebp = (head: Uint8Array): boolean =>
  head.length > 20 && String.fromCharCode(...head.slice(8, 16)) === "WEBPVP8X" && (head[20]! & 0x02) !== 0;

export interface ShrunkImage {
  file: File;
  /** Küçük kopya (JPEG); görsel değilse ya da üretilemediyse null. */
  thumb: Blob | null;
}

type Draw = (ctx: CanvasRenderingContext2D) => void;

function paint(w: number, h: number, background: string | null, draw: Draw): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingQuality = "high";
  draw(ctx);
  return canvas;
}

/** İstenen türde kodlar; tarayıcı o türü üretemiyorsa (sessizce PNG verir) null. Tuval belleği hemen bırakılır. */
async function encode(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));
  canvas.width = 0;
  canvas.height = 0;
  return blob?.type === mime ? blob : null;
}

async function smaller(file: File, bitmap: ImageBitmap): Promise<File> {
  const ext = extensionOf(file.name);
  if (!SHRINKABLE.includes(ext)) return file;
  if (ext === "webp" && isAnimatedWebp(new Uint8Array(await file.slice(0, 21).arrayBuffer()))) return file;
  const { w, h } = targetSize(bitmap.width, bitmap.height);
  if (w * h > PIXELS_MAX) return file;
  const draw: Draw = (ctx) => ctx.drawImage(bitmap, 0, 0, w, h);
  const blob =
    (await encode(paint(w, h, null, draw), "image/webp", 0.82)) ??
    (await encode(paint(w, h, "#fff", draw), "image/jpeg", 0.85));
  if (!blob || !worthIt(file.name, file.size, blob.size)) return file;
  return new File([blob], shrunkName(file.name, blob.type), { type: blob.type, lastModified: file.lastModified });
}

/** Ortadan kare kırpılmış küçük kopya. */
function thumbnail(bitmap: ImageBitmap): Promise<Blob | null> {
  const side = Math.min(bitmap.width, bitmap.height);
  const x = (bitmap.width - side) / 2;
  const y = (bitmap.height - side) / 2;
  const canvas = paint(THUMB_EDGE, THUMB_EDGE, "#fff", (ctx) =>
    ctx.drawImage(bitmap, x, y, side, side, 0, 0, THUMB_EDGE, THUMB_EDGE),
  );
  return encode(canvas, "image/jpeg", 0.7);
}

/** Yüklenecek dosya ve küçük kopyası. Görsel olmayan ya da açılamayan dosya olduğu gibi döner. */
export async function shrinkImage(file: File): Promise<ShrunkImage> {
  if (![...SHRINKABLE, "gif"].includes(extensionOf(file.name))) return { file, thumb: null };
  let bitmap: ImageBitmap;
  try {
    // "from-image": telefonun yan çektiği fotoğraf dik çizilir (yön bilgisi yeni dosyada kalmaz).
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return { file, thumb: null };
  }
  try {
    const out = await smaller(file, bitmap).catch(() => file);
    const thumb = await Promise.resolve()
      .then(() => thumbnail(bitmap))
      .catch(() => null);
    return { file: out, thumb };
  } finally {
    bitmap.close();
  }
}
