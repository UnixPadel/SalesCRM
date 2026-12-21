/**
 * "Temas kaydet" diyaloğunun saf durum mantığı (Faz 7g, iş emri §5.3). Kural yazmaz: varsayılanlar sunucunun
 * `contact-form` yanıtından, listeler `/reference.contactRules`'tan okunur [M-B1]. React ve DOM yok (test edilir).
 */
import type {
  ActivityOutcomeDto,
  ActivityTypeDto,
  StageCodeDto,
  TrackingReferenceDto,
} from "../../modules/sales-pipeline/api/dto";
import type { ContactFormDto, LogContactBody } from "../../modules/sales-pipeline/api/dto.contact";
import { displayCurrency } from "../../state/currency";

export type ContactRules = TrackingReferenceDto["contactRules"];

export interface DialogState {
  activityId: string | null;
  type: ActivityTypeDto;
  outcome: ActivityOutcomeDto;
  replied: boolean;
  note: string;
  /** null = şimdi. Değer `datetime-local` biçimi (yerel). */
  occurredAt: string | null;
  planNext: boolean;
  nextType: ActivityTypeDto;
  /** ISO; boş = sunucu varsayılanı. */
  nextDueAt: string;
  /** undefined = dokunma. */
  status: string | null | undefined;
  /**
   * "Aşama" satırında kullanıcının seçtiği sütun (2026-12-21); lead'in bulunduğu aşama "aynı kalsın" demektir.
   * undefined = dokunulmadı: sonucun önerdiği sütun geçerlidir (`stageChoice`).
   */
  stage: StageCodeDto | undefined;
  amount: string;
  currency: string;
  lostReason: string;
  /** Kaybedildi açıklaması (A4): LOST seçiliyken zorunlu. */
  lostNote: string;
}

export const isTerminalStage = (s: StageCodeDto) => s === "WON" || s === "LOST";

/** Aşama sırası; yalnız "ileri mi" karşılaştırması için (sunucudaki `stageIndex` ile aynı sıra). */
const STAGE_ORDER: readonly StageCodeDto[] = ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL", "WON", "LOST"];
const behind = (a: StageCodeDto, b: StageCodeDto) => STAGE_ORDER.indexOf(a) < STAGE_ORDER.indexOf(b);

/**
 * Müşteri durumu → pano (2026-12-01): bu durum seçilince lead'in ileri taşınacağı aşama, yoksa null. Kural
 * `/reference.contactRules.statusStages`'tan gelir; sunucu `stageForStatus` ile aynısını uygular (yalnız ileri,
 * kapanmış lead'e dokunmaz).
 */
export function statusStage(
  rules: Pick<ContactRules, "statusStages">,
  status: string | null | undefined,
  current: StageCodeDto,
): StageCodeDto | null {
  if (!status) return null;
  const target = rules.statusStages[status];
  if (!target || isTerminalStage(current) || !behind(current, target)) return null;
  return target;
}

export function defaultsFor(form: ContactFormDto, type: ActivityTypeDto, outcome: ActivityOutcomeDto) {
  return form.defaults[type]?.[outcome] ?? { next: null, stage: null };
}

/** Kanalın varsayılan sonucu (`/reference.contactRules.defaultOutcome`). */
export const defaultOutcome = (type: ActivityTypeDto, rules: ContactRules): ActivityOutcomeDto =>
  rules.defaultOutcome[type] ?? "awaiting_reply";

export const showsReplied = (outcome: ActivityOutcomeDto, rules: ContactRules) =>
  rules.repliedFlagOutcomes.includes(outcome);

export const repliedDefault = (type: ActivityTypeDto, rules: ContactRules) => rules.repliedDefaultTypes.includes(type);

/** Müşteri durumu alanı yalnız konuşulan temaslarda görünür (Dönüş, Olumsuz, Anlaşma, Teklif ya da "cevap verdi"). */
export const showsStatus = (form: ContactFormDto, s: Pick<DialogState, "outcome" | "replied">, rules: ContactRules) =>
  form.canSetStatus && (rules.statusOutcomes.includes(s.outcome) || (showsReplied(s.outcome, rules) && s.replied));

/** Seçime göre başlangıç değerleri; kanal ya da sonuç değişince yeniden hesaplanır. */
export function initialState(
  form: ContactFormDto,
  rules: ContactRules,
  opts: { type?: ActivityTypeDto; outcome?: ActivityOutcomeDto; activityId?: string | null } = {},
): DialogState {
  // Kanal önceden seçiliyse (liste hücresi, bağlantı) o kanalın planı tamamlanır; başka kanalın planı değil.
  const activityId =
    opts.activityId !== undefined
      ? opts.activityId
      : opts.type
        ? (form.completableByType[opts.type] ?? null)
        : form.completableId;
  const planned = form.openActivities.find((a) => a.id === activityId);
  const type = opts.type ?? planned?.type ?? form.defaultType;
  const outcome = opts.outcome ?? defaultOutcome(type, rules);
  return retarget(
    {
      activityId,
      type,
      outcome,
      replied: false,
      note: "",
      occurredAt: null,
      planNext: true,
      nextType: type,
      nextDueAt: "",
      status: undefined,
      stage: undefined,
      amount: "",
      // Lead'in çalışma para birimi, yoksa hesap menüsündeki görünüm para birimi.
      currency: form.lead.currency || displayCurrency(),
      lostReason: "",
      lostNote: "",
    },
    form,
    rules,
  );
}

/**
 * Kanal ya da sonuç değişince bağlı alanları (cevap işareti, sonraki takip) sunucu varsayılanına çeker. Kullanıcının
 * seçtiği sütun (`stage`) kalır; yeni sonuçla seçilemez olduysa `stageChoice` önerilene döner.
 */
export function retarget(s: DialogState, form: ContactFormDto, rules: ContactRules): DialogState {
  const replied = showsReplied(s.outcome, rules) ? repliedDefault(s.type, rules) : false;
  const d = defaultsFor(form, s.type, s.outcome);
  return {
    ...s,
    replied,
    planNext: d.next !== null,
    nextType: d.next?.type ?? s.type,
    nextDueAt: d.next?.dueAt ?? "",
  };
}

/** Hücreden gelen sonuç ("Teklif gönderildi", "Dönüş alındı") kullanıcı değiştirmedikçe kanal değişiminde korunur. */
const outcomeFor = (
  s: DialogState,
  type: ActivityTypeDto,
  rules: ContactRules,
  preset: ActivityOutcomeDto | undefined,
): ActivityOutcomeDto => (preset && s.outcome === preset ? preset : defaultOutcome(type, rules));

/** Kanal değişimi. Kullanıcı planı elle seçmediyse (`planLocked`) tamamlanacak plan yeni kanala göre yeniden seçilir. */
export function changeChannel(
  s: DialogState,
  type: ActivityTypeDto,
  form: ContactFormDto,
  rules: ContactRules,
  o: { presetOutcome: ActivityOutcomeDto | undefined; planLocked: boolean },
): DialogState {
  return retarget(
    {
      ...s,
      type,
      outcome: outcomeFor(s, type, rules, o.presetOutcome),
      activityId: o.planLocked ? s.activityId : (form.completableByType[type] ?? null),
    },
    form,
    rules,
  );
}

/** Tamamlanacak planın elle seçimi: kanal planın türü olur, hücreden gelen sonuç korunur. */
export function pickPlan(
  s: DialogState,
  plan: { id: string; type: ActivityTypeDto },
  form: ContactFormDto,
  rules: ContactRules,
  presetOutcome: ActivityOutcomeDto | undefined,
): DialogState {
  return retarget(
    { ...s, activityId: plan.id, type: plan.type, outcome: outcomeFor(s, plan.type, rules, presetOutcome) },
    form,
    rules,
  );
}

/** Pencerede değiştirilen müşteri durumunun taşıyacağı aşama (sunucu aynı koşulla uygular); yoksa null. */
export function statusDrivenTarget(s: DialogState, form: ContactFormDto, rules: ContactRules): StageCodeDto | null {
  if (s.status === undefined || s.status === form.lead.customerStatus || !showsStatus(form, s, rules)) return null;
  return statusStage(rules, s.status, form.lead.currentStage);
}

/** Müşteri durumu seçimi: "İlgisiz" kayıp nedenini önseçer (2026-12-03); durum değişince önseçim geri alınır. */
export function setStatus(s: DialogState, status: string | null, rules: ContactRules): DialogState {
  const preset = status ? rules.statusLostReasons[status] : undefined;
  const before = s.status ? rules.statusLostReasons[s.status] : undefined;
  const lostReason = preset ?? (s.lostReason === before ? "" : s.lostReason);
  return { ...s, status, lostReason };
}

export interface StageOption {
  code: StageCodeDto;
  /** Lead'in bulunduğu sütun: seçilirse aşama değişmez. */
  current: boolean;
  /** Bu sonuç ya da müşteri durumuyla seçilemez. */
  disabled: boolean;
}

export interface StageChoice {
  /** Önce bulunduğu sütun, sonra ileri sütunlar (pano sırası). */
  options: StageOption[];
  selected: StageCodeDto;
  /** "Olumsuz" sonucu ya da "İlgisiz" durumu: yalnız Kaybedildi. */
  locked: boolean;
  /** Seçilebilen en gerideki sütun bulunduğu aşamadan ilerideyse o sütun; yoksa null. */
  floor: StageCodeDto | null;
}

/**
 * "Aşama" satırı (2026-12-21): panodaki sütunlar. Kullanıcı izinli her ileri sütunu seçebilir; sonuç yalnız önerir.
 * Sunucudaki `contactStageTargets` ile aynı sınırlar: "Olumsuz" ve "İlgisiz" yalnız Kaybedildi'dir; sonucun sabit
 * satırı (Teklif gönderildi → Sıcak lead, Dönüş alındı → Üzerinde çalışılıyor) ve olumlu müşteri durumu tabandır;
 * Yeni lead her temasla en az İletişim kuruldu olur. Seçim yoksa ya da seçilemez olduysa taban, o da yoksa bulunduğu
 * sütun seçilidir.
 */
export function stageChoice(s: DialogState, form: ContactFormDto, rules: ContactRules): StageChoice {
  const current = form.lead.currentStage;
  const forward = form.stageOptions;
  const line = defaultsFor(form, s.type, s.outcome).stage;
  const fixed = line?.mode === "fixed" && forward.includes(line.target) ? line.target : null;
  const byStatus = statusDrivenTarget(s, form, rules);
  const locked = forward.includes("LOST") && (fixed === "LOST" || byStatus === "LOST");
  let floor: StageCodeDto | null = current === "NEW" && forward.includes("CONTACTED") ? "CONTACTED" : null;
  for (const t of [fixed, byStatus]) {
    if (t && !isTerminalStage(t) && forward.includes(t) && (!floor || behind(floor, t))) floor = t;
  }
  if (locked) floor = "LOST";
  const disabled = (code: StageCodeDto) =>
    locked ? code !== "LOST" : floor !== null && (code === current || behind(code, floor));
  const options = [current, ...forward].map((code) => ({ code, current: code === current, disabled: disabled(code) }));
  const picked = options.find((o) => o.code === s.stage && !o.disabled);
  return { options, selected: picked?.code ?? floor ?? current, locked, floor };
}

/** Kaydedince istenecek aşama; lead bulunduğu sütunda kalıyorsa null. */
export function effectiveTarget(s: DialogState, form: ContactFormDto, rules: ContactRules): StageCodeDto | null {
  const { selected } = stageChoice(s, form, rules);
  return selected === form.lead.currentStage ? null : selected;
}

/** Sonraki takip alanı gösterilir mi: lead kapalıysa ya da hedef aşama kapatıyorsa hayır. */
export function nextBlocked(s: DialogState, form: ContactFormDto, rules: ContactRules): "closed" | null {
  if (isTerminalStage(form.lead.currentStage)) return "closed";
  const target = effectiveTarget(s, form, rules);
  if (target && rules.noNextTargets.includes(target)) return "closed";
  return null;
}

/**
 * Sonraki adım kuralı (lead temizliği, 2026-12-15): sunucu açtıysa (`requireNextStep`), lead açık kalıyor ve bu
 * kayıttan sonra başka açık iş kalmıyorsa sonraki takip planlanmalı. Teklif ve kapanış hedeflerinde (`nextBlocked`)
 * aranmaz. Müşteri henüz dönüş vermediyse sonraki adımı dönüş zinciri hatırlatır (`form.lead.replyChain`), iş
 * istenmez; bu kayıt dönüş sayılıyorsa zincir durur ve iş istenir. Yönetici (`admin`) muaftır (2026-12-11 kuralı).
 */
export function needsNext(s: DialogState, form: ContactFormDto, rules: ContactRules, admin = false): boolean {
  if (admin || !rules.requireNextStep || s.planNext || nextBlocked(s, form, rules) !== null) return false;
  const repliesNow = (showsReplied(s.outcome, rules) && s.replied) || rules.replyOutcomes.includes(s.outcome);
  if (form.lead.replyChain && !repliesNow) return false;
  return form.openActivities.every((a) => a.id === s.activityId);
}

/** "Sonraya bırak" kısayolu: bugünden `days` gün sonra, yerel saat 10:00 (ISO). */
export function parkedDue(days: number, now: Date = new Date()): string {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  d.setHours(10, 0, 0, 0);
  return d.toISOString();
}

const amountOk = (v: string) => /^\d+([.,]\d{1,2})?$/.test(v.trim()) && Number(v.replace(",", ".")) > 0;

/** İlk iletişimde dosyanın zorunlu olduğu kanallar: WhatsApp ve telefon. */
export const FILE_REQUIRED_CHANNELS: readonly ActivityTypeDto[] = ["whatsapp", "call"];

const isLaterStage = (target: StageCodeDto | null): target is StageCodeDto =>
  !!target && target !== "NEW" && target !== "CONTACTED";

const channelPurpose = (type: ActivityTypeDto): string =>
  type === "whatsapp" || type === "call" || type === "email" ? `attach.purpose.${type}` : "attach.purpose.contact";

/**
 * Dosya kuralı (2026-12-03): kutu her pencerede görünür, yalnız ilk iletişimde zorunludur. İlk iletişim = lead Yeni
 * lead'den çıkıyor (İletişim kuruldu ya da onu atlayarak Üzerinde çalışılıyor, Sıcak lead, Kazanıldı), kanal WhatsApp ya
 * da telefon. Kaybedildi'ye geçişte istenmez. `type` null: pencere temas kaydetmiyor (aşama penceresi, kanal sorulmadı).
 * İpucu zorunluysa kanalın; değilse aşama ilerliyorsa o aşamanın, yoksa kanalın metnidir.
 * Yönetici (`admin`, 2026-12-11) muaftır: kutu görünür, dosya isteğe bağlıdır.
 */
export function evidenceRule(
  type: ActivityTypeDto | null,
  from: StageCodeDto,
  target: StageCodeDto | null,
  admin = false,
): { required: boolean; purposeKey: string } {
  const firstContact = from === "NEW" && target !== null && target !== "NEW" && target !== "LOST";
  const required = !admin && firstContact && type !== null && FILE_REQUIRED_CHANNELS.includes(type);
  const byStage = isLaterStage(target) && !required;
  return {
    required,
    purposeKey: byStage ? `attach.purpose.${target}` : type ? channelPurpose(type) : "attach.purpose.contact",
  };
}

/**
 * Kaydet pasifken altında yazılan gerekçeler (çeviri anahtarları). `fileCount` seçilen dosya sayısıdır; dosya
 * `evidenceRule`'a göre gerekiyorsa ve yoksa "contact.needFile" eklenir. Verilmezse dosya denetlenmez.
 * Yönetici (`admin`, 2026-12-11) dosya ve Kaybedildi notundan muaftır; tutar ve kayıp nedeni herkese zorunludur.
 */
export function saveBlockers(
  s: DialogState,
  form: ContactFormDto,
  rules: ContactRules,
  nowMs: number,
  fileCount?: number,
  admin = false,
): string[] {
  const out: string[] = [];
  const target = effectiveTarget(s, form, rules);
  // Görüşme notu isteğe bağlıdır (2026-11-25; 2026-11-19'dan beri zorunluydu).
  if (
    fileCount !== undefined &&
    fileCount < 1 &&
    evidenceRule(s.type, form.lead.currentStage, target, admin).required
  ) {
    out.push("contact.needFile");
  }
  if (target === "WON" && !amountOk(s.amount)) out.push("contact.needAmount");
  // Teklif tutarı isteğe bağlıdır; ama yazıldıysa okunamayan tutar sessizce düşmesin.
  if (target === "PROPOSAL" && s.amount.trim() && !amountOk(s.amount)) out.push("contact.badAmount");
  if (target === "LOST" && !s.lostReason) out.push("contact.needReason");
  if (!admin && target === "LOST" && !s.lostNote.trim()) out.push("contact.needLostNote");
  if (needsNext(s, form, rules, admin)) out.push("contact.needNext");
  if (s.occurredAt && new Date(s.occurredAt).getTime() > nowMs + rules.futureToleranceMinutes * 60_000) {
    out.push("contact.futureTime");
  }
  return out;
}

/** Gövde (tek istek): temas, plan tamamlama, takip, durum ve aşama birlikte. */
export function buildBody(s: DialogState, form: ContactFormDto, rules: ContactRules): LogContactBody {
  const target = effectiveTarget(s, form, rules);
  const blocked = nextBlocked(s, form, rules);
  const body: LogContactBody = {
    activityId: s.activityId,
    type: s.type,
    outcome: s.outcome,
    customerReplied: showsReplied(s.outcome, rules) && s.replied,
    note: s.note.trim(),
    next:
      !blocked && s.planNext && s.nextDueAt ? { type: s.nextType, dueAt: new Date(s.nextDueAt).toISOString() } : null,
  };
  if (s.occurredAt) body.occurredAt = new Date(s.occurredAt).toISOString();
  if (s.status !== undefined && showsStatus(form, s, rules)) body.customerStatus = s.status;
  if (target) {
    body.stage = { target };
    if (target === "WON" || (target === "PROPOSAL" && amountOk(s.amount))) {
      body.stage.value = { amount: Number(s.amount.replace(",", ".")), currency: s.currency };
    }
    if (target === "LOST") {
      body.stage.lostReasonCode = s.lostReason;
      body.stage.lostNote = s.lostNote.trim();
    }
  }
  return body;
}

/** `datetime-local` değeri (yerel saat) ↔ ISO. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
