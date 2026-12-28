/**
 * "Dönüş alındı" üç seçenektir: İlgili, İlgisiz (2026-12-16) ve Teklif bekliyor (2026-12-28). Ayrı bir sonuç kodu yoktur: hepsi
 * `reply_received` sonucudur, farkı müşteri durumudur. İlgisiz durumu sunucuda lead'i Kaybedildi'ye taşır (neden ve not
 * zorunlu, `stageForStatus`); İlgili ve Teklif bekliyor ise Üzerinde çalışılıyor'a (sonuçtan gelen sabit satır,
 * `stageLine`).
 */
import type { ActivityOutcomeDto } from "../../modules/sales-pipeline/api/dto";
import type { ContactFormDto } from "../../modules/sales-pipeline/api/dto.contact";
import { retarget, setStatus, type ContactRules, type DialogState } from "./dialogState";

export type ReplyChoice = "interested" | "waiting_proposal" | "not_interested";

const NOT_INTERESTED = "not_interested";
const WAITING_PROPOSAL = "waiting_proposal";

const effectiveStatus = (s: DialogState, form: ContactFormDto): string | null =>
  s.status === undefined ? (form.lead.customerStatus ?? null) : s.status;

/** Pencerede seçili "Dönüş alındı" seçeneği; sonuç "Dönüş alındı" değilse null. */
export function replyChoice(s: DialogState, form: ContactFormDto): ReplyChoice | null {
  if (s.outcome !== "reply_received") return null;
  const status = effectiveStatus(s, form);
  return status === NOT_INTERESTED || status === WAITING_PROPOSAL ? status : "interested";
}

/**
 * Seçeneği uygular: sonuç "Dönüş alındı" olur, müşteri durumu yazılır. İlgili, lead'de zaten olumlu bir durum varsa
 * (ör. "Alıcı – proje hazır") onu korur; yoksa "İlgili" yazar. Teklif bekliyor kendi durumunu yazar.
 */
export function pickReply(s: DialogState, choice: ReplyChoice, form: ContactFormDto, rules: ContactRules): DialogState {
  const base = s.outcome === "reply_received" ? s : retarget({ ...s, outcome: "reply_received" }, form, rules);
  if (choice !== "interested") return setStatus(base, choice, rules);
  const positive = (x: string | null | undefined) => (x && x !== NOT_INTERESTED && x !== WAITING_PROPOSAL ? x : null);
  const status = positive(s.status) ?? positive(form.lead.customerStatus) ?? "interested";
  return setStatus(base, status, rules);
}

/**
 * Başka bir sonuca geçiş. "Dönüş alındı" seçeneğinin yazdığı müşteri durumu geri alınır (lead'in pencere açılmadan
 * önceki durumu görünür) ve önseçtiği kayıp nedeni silinir; yoksa "İlgili" seçip Olumsuz'a geçen kullanıcı lead'i
 * "İlgili" durumuyla kaydederdi.
 */
export function pickOutcome(
  s: DialogState,
  outcome: ActivityOutcomeDto,
  form: ContactFormDto,
  rules: ContactRules,
): DialogState {
  const base = s.outcome === "reply_received" ? { ...setStatus(s, null, rules), status: undefined } : s;
  return retarget({ ...base, outcome }, form, rules);
}
