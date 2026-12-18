/**
 * UnixPadelST proforma işareti (2026-12-10): lead "Sıcak lead"e taşınırken, öteki programda bu müşterinin
 * "Proforma gönderildi" işaretini bekleyen siparişleri sorulur. Tutar dönmez.
 */

/** UnixPadelST'de işaret bekleyen sipariş ya da teklif. */
export interface StProformaOrderDto {
  /** SiparisAlTablo.SiparisAlID */
  id: number;
  /** Sipariş no; teklifse teklif no. */
  no: string;
  kind: "order" | "quote";
  /** Proforma adımının başladığı an: kayıt / revize, eski akışta Sipariş Kontrolü onayı (ISO 8601, UTC); bilinmiyorsa null. */
  waitingSince: string | null;
}

/** GET /leads/:id/st-proforma-orders — bağ yoksa, yetki yoksa ya da öteki program hazır değilse boş liste. */
export interface StProformaOrdersDto {
  orders: StProformaOrderDto[];
}

/** POST /leads/:id/st-proforma-sent */
export interface StProformaSentBody {
  orderIds: number[];
}

/** İşaretlenenler ve işaretlenemeyenler (bu arada işaretlenmiş, reddedilmiş, silinmiş ya da başkasının). */
export interface StProformaSentDto {
  marked: number[];
  failed: number[];
}
