/**
 * Pano sütun başlığı (2026-12-01): "Sıcak lead (teklif gönderildi)" gibi uzun aşama adlarında parantez içi küçük bir
 * alt satır olur; dar sütunda ad taşmaz. Parantezsiz adlar olduğu gibi kalır. Üç dilde aynı biçim (AR_REF de parantezli).
 */
export function splitStageName(name: string): { main: string; sub: string | null } {
  const m = /^(.*\S)\s*\(([^()]+)\)$/.exec(name.trim());
  return m ? { main: m[1]!, sub: m[2]! } : { main: name, sub: null };
}
