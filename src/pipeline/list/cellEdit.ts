/**
 * Lead listesinde hücreye tıklayarak düzenleme: hangi hücre, kim için, ne yapar. Kural: hücre ancak tıklama onu
 * değiştirebiliyorsa tıklanır olur. Temastan türeyen sütunlar doğrudan yazılmaz; doğru temas kaydı açılır ve işaret
 * ondan doğar. Yetkiler sunucudakiyle aynıdır (sunucu ayrıca denetler). Saf: React ve DOM yok.
 */
import type {
  ActivityOutcomeDto,
  ActivityTypeDto,
  LeadListDto,
  ReferenceDto,
  StageCodeDto,
} from "../../modules/sales-pipeline/api/dto";
import { isFormLead } from "../../modules/sales-pipeline/domain/formLead";

export type CellForm = "note" | "products" | "contact" | "plan" | "warnings";

/** "İletişim kaydet" penceresinin hücreden gelen ön seçimi. */
export interface LogPreset {
  type?: ActivityTypeDto;
  outcome?: ActivityOutcomeDto;
  activityId?: string;
  pickChannel?: boolean;
}

export type CellAction = { kind: "log"; preset: LogPreset } | { kind: "pick" } | { kind: "form"; form: CellForm };

export interface CellPerms {
  /** Lead üzerinde işlem yapabilir: görüntüleyici değil; yönetici, sorumlu ya da havuz lead'i. */
  canAct: boolean;
  /** Yönetici (görüntüleyici değil). */
  admin: boolean;
  canEditProducts: boolean;
  /** Not: formdan gelen lead'de yalnız yönetici (2026-12-07, `isFormLead`). */
  canEditNote: boolean;
}

/** Lead üzerinde işlem yetkisi (sunucudaki kuralla aynı): yönetici, sorumlusu ya da havuz lead'i. */
export function canActOn(
  ownerId: string | null,
  who: { userId: string | null; isAdmin: boolean; isViewer: boolean },
): boolean {
  return !who.isViewer && (who.isAdmin || !ownerId || (who.userId !== null && ownerId === who.userId));
}

export function cellPerms(
  l: Pick<LeadListDto, "assignedUserId" | "source" | "platformLeadId" | "extraAnswers">,
  who: { userId: string | null; isAdmin: boolean; isViewer: boolean; repsEditProducts: boolean },
): CellPerms {
  const admin = who.isAdmin && !who.isViewer;
  const own = who.userId !== null && l.assignedUserId === who.userId;
  const canAct = canActOn(l.assignedUserId, who);
  return {
    canAct,
    admin,
    canEditProducts: admin || (!who.isViewer && who.repsEditProducts && own),
    canEditNote: admin || (canAct && !isFormLead(l)),
  };
}

const log = (preset: LogPreset = {}): CellAction => ({ kind: "log", preset });
const form = (name: CellForm): CellAction => ({ kind: "form", form: name });
const PICK: CellAction = { kind: "pick" };

/** Form cevabı sütunları → lead alanı. */
export const ANSWER_COLUMNS = {
  site: "installSite",
  timeline: "installTimeline",
  profile: "customerProfile",
  band: "courtCountBand",
} as const;

export const isTerminalLead = (l: Pick<LeadListDto, "currentStage">): boolean =>
  l.currentStage === "WON" || l.currentStage === "LOST";

/** Hücrenin tıklama eylemi; null = düz metin. */
export function cellAction(colId: string, l: LeadListDto, p: CellPerms): CellAction | null {
  const act = (a: CellAction | null) => (p.canAct ? a : null);
  const admin = (a: CellAction | null) => (p.admin ? a : null);
  switch (colId) {
    case "mail":
      return act(log({ type: "email", pickChannel: true }));
    case "wa":
      return act(log({ type: "whatsapp", pickChannel: true }));
    case "other":
      return act(log({ type: "call", pickChannel: true }));
    case "proposal":
      return act(l.proposal.given ? null : log({ outcome: "proposal_sent", pickChannel: true }));
    case "last":
    case "count":
      return act(log());
    case "first":
      return act(l.contact.firstAt ? null : log());
    case "next":
      // Kaybedildi'de de yeniden iletişim tarihi değiştirilebilir (2026-12-07); zincir tarihi varken "plan" formu
      // "Takip tarihini değiştir" kipinde açılır (CellEditors).
      if (l.currentStage === "WON") return null;
      return act(l.nextActivity ? log({ type: l.nextActivity.type, activityId: l.nextActivity.id }) : form("plan"));
    case "status":
      return act(PICK);
    case "stage":
      return act(isTerminalLead(l) ? null : PICK);
    case "note":
      return p.canEditNote ? form("note") : null;
    case "products":
      return p.canEditProducts ? form("products") : null;
    case "owner":
    case "country":
    case "site":
    case "timeline":
    case "profile":
    case "band":
      return admin(PICK);
    case "phone":
      return admin(form("contact"));
    case "email":
      return admin(l.email ? null : form("contact"));
    case "warn":
      return admin(l.warnings.length ? form("warnings") : null);
    default:
      return null;
  }
}

/** Gidilebilecek aşamalar: yalnız ileri (Kaybedildi dahil); kapanmış aşamadan hiçbiri. Sıra `/reference`'tan gelir. */
export function forwardStages(stages: ReferenceDto["stages"], from: StageCodeDto): StageCodeDto[] {
  const i = stages.findIndex((s) => s.code === from);
  if (i < 0 || stages[i]!.isTerminal) return [];
  return stages.slice(i + 1).map((s) => s.code);
}

/**
 * Düzenleme sonrası satır sırası: görünüm değişene kadar aynı satırlar aynı yerde kalır, süzgece artık uymasalar da
 * (kullanıcı ✔ işaretini görür, alttaki satır imlecin altına kaymaz). Güncel veri `rows`'tan, sunucu süzgecinin
 * dışına düşmüş satır `extra`'dan gelir; ikisinde de olmayan satır düşer.
 */
export function frozenRows(
  ids: readonly string[],
  rows: readonly LeadListDto[],
  extra: ReadonlyMap<string, LeadListDto>,
): LeadListDto[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const row = byId.get(id) ?? extra.get(id);
    return row ? [row] : [];
  });
}
