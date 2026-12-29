/**
 * Toplu işlemin saf mantığı (2026-12-22): seçim, onay penceresindeki sayılar ve parça parça gönderim. React ve DOM yok.
 *
 * Seçim her zaman ekrandaki satırlarla kesişir: süzgeç değişince görünmeyen lead'e işlem uygulanmaz.
 */
import type {
  BulkSkippedDto,
  BulkStageDoneDto,
  ReferenceDto,
  StageCodeDto,
} from "../../modules/sales-pipeline/api/dto";
import { statusStage } from "../contact/dialogState";
import { forwardStages } from "../list/cellEdit";

/** Toplu işlemin bir lead hakkında bilmesi gerekenler; Bugün ve Lead Listesi kendi satırından doldurur. */
export interface BulkLead {
  id: string;
  name: string;
  stage: StageCodeDto;
  /** Müşteri durumu; girilmemişse null. */
  status: string | null;
  ownerId: string | null;
  /** Tamamlanmış iletişim kaydı var: satışçı ancak bu lead'leri toplu ilerletebilir (sunucu: `requireContact`). */
  contacted: boolean;
}

/** Aşama ve geri al isteğindeki en çok lead (sunucudaki BULK_STAGE_MAX); büyük seçim parçalar hâlinde gider. */
export const BULK_CHUNK = 50;
/** Sorumlu isteğindeki en çok lead (sunucudaki BULK_ASSIGN_MAX): kişi istek başına tek özet bildirim alır. */
export const BULK_ASSIGN_CHUNK = 2000;
/** "Pano değiştir" menüsündeki sütunlar, pano sırasıyla. Kazanıldı yok: tutarı lead başınadır. */
export const BULK_TARGETS: readonly StageCodeDto[] = ["CONTACTED", "QUALIFIED", "PROPOSAL", "LOST"];

/** Aynı lead birden çok satırdaysa (Bugün: iki iş) bir kez sayılır. */
export function uniqueLeads(rows: readonly BulkLead[]): BulkLead[] {
  return [...new Map(rows.map((l) => [l.id, l])).values()];
}

export function toggleIds(cur: ReadonlySet<string>, ids: readonly string[], on: boolean): ReadonlySet<string> {
  const next = new Set(cur);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return next;
}

/** "Tümünü seç" kutucuğunun durumu. */
export function checkState(cur: ReadonlySet<string>, ids: readonly string[]): "none" | "some" | "all" {
  const n = ids.filter((id) => cur.has(id)).length;
  return n === 0 ? "none" : n === ids.length ? "all" : "some";
}

export interface StagePreview {
  /** Değişmesi beklenen lead'ler. */
  go: BulkLead[];
  /** Kazanıldı / Kaybedildi: atlanır. */
  closed: number;
  /** Hedef aşamada ya da ilerisinde: atlanır. */
  ahead: number;
  /** Satışçı, Kaybedildi dışı: iletişim kaydı olmadığı için atlanır. */
  noContact: number;
  /** Satışçı: ortak havuzdan kendisine geçecek lead sayısı. */
  claimed: number;
}

export function previewStage(
  leads: readonly BulkLead[],
  target: StageCodeDto,
  stages: ReferenceDto["stages"],
  isAdmin: boolean,
): StagePreview {
  const closed = leads.filter((l) => stages.find((s) => s.code === l.stage)?.isTerminal);
  const open = leads.filter((l) => forwardStages(stages, l.stage).includes(target));
  const go = isAdmin || target === "LOST" ? open : open.filter((l) => l.contacted);
  return {
    go,
    closed: closed.length,
    ahead: leads.length - closed.length - open.length,
    noContact: open.length - go.length,
    claimed: isAdmin ? 0 : go.filter((l) => l.ownerId === null).length,
  };
}

export interface StatusPreview {
  /** Müşteri durumu değişecek lead'ler. */
  go: BulkLead[];
  /** Durumu zaten bu: atlanır. */
  same: number;
  /** Durumla birlikte geçilecek aşama ve geçecek lead sayısı (kapanmış ve ilerideki lead aşamasında kalır). */
  target: StageCodeDto | null;
  moved: number;
  /** Satışçı: aşaması değişecek ama iletişim kaydı olmadığı için atlanır. */
  noContact: number;
  claimed: number;
}

/** Müşteri durumu işleminin özeti; sunucudaki tekli kuralla aynı (`statusStage`). */
export function previewStatus(
  leads: readonly BulkLead[],
  status: string | null,
  rules: Parameters<typeof statusStage>[0],
  isAdmin: boolean,
): StatusPreview {
  const stageOf = (l: BulkLead) => statusStage(rules, status, l.stage);
  // "İlgisiz" açık lead'de durmaz: durumu aynı görünse de Kaybedildi'ye geçer.
  const change = leads.filter((l) => l.status !== status || stageOf(l) === "LOST");
  const go = change.filter((l) => {
    const to = stageOf(l);
    return isAdmin || l.contacted || to === null || to === "LOST";
  });
  const moving = go.filter((l) => stageOf(l) !== null);
  return {
    go,
    same: leads.length - change.length,
    target: moving[0] ? stageOf(moving[0]) : null,
    moved: moving.length,
    noContact: change.length - go.length,
    claimed: isAdmin ? 0 : go.filter((l) => l.ownerId === null).length,
  };
}

export interface BulkOutcome {
  /** Aşama ve müşteri durumu işleminde geri alınabilir değişiklikler; geri al ve sorumlu işleminde yalnız kimlik dolu. */
  done: BulkStageDoneDto[];
  skipped: BulkSkippedDto[];
  /** Yarıda kaldıysa: yanıtı alınamayan ya da hiç gönderilmeyen lead sayısı ve hata. */
  missing: number;
  error: unknown;
}

/**
 * Parçaları sırayla yollar. Bir parça hata verirse durur ve o ana kadar yapılanı döndürür: kullanıcı neyin değiştiğini
 * görür, geri alabilir. İlk parça hata verirse hiçbir şey bilinmiyordur; hata olduğu gibi fırlatılır.
 */
export async function runChunks<T>(
  items: readonly T[],
  send: (part: T[]) => Promise<{ done: BulkStageDoneDto[]; skipped: BulkSkippedDto[] }>,
  onProgress: (processed: number) => void,
  size = BULK_CHUNK,
): Promise<BulkOutcome> {
  const out: BulkOutcome = { done: [], skipped: [], missing: 0, error: null };
  for (let i = 0; i < items.length; i += size) {
    try {
      const r = await send(items.slice(i, i + size));
      out.done.push(...r.done);
      out.skipped.push(...r.skipped);
    } catch (e) {
      if (i === 0) throw e;
      return { ...out, missing: items.length - i, error: e };
    }
    onProgress(Math.min(items.length, i + size));
  }
  return out;
}

/** Atlananlar nedene göre toplanır; adlar seçimden gelir (sunucu ad göndermez). */
export function skippedByReason(
  skipped: readonly BulkSkippedDto[],
  leads: readonly BulkLead[],
): { code: string; names: string[] }[] {
  const names = new Map(leads.map((l) => [l.id, l.name]));
  const groups = new Map<string, string[]>();
  for (const s of skipped) groups.set(s.code, [...(groups.get(s.code) ?? []), names.get(s.leadId) ?? s.leadId]);
  return [...groups].map(([code, list]) => ({ code, names: list }));
}
