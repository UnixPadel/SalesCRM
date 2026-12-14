/**
 * Bir kerelik düzeltme (2026-12-14): "UNIXPADEL Form Kampanyası Verisi" Excel'inden yönetici oturumuyla, elle lead
 * uç noktasından toplu açılan geçmiş form lead'leri. Uç nokta tarih ve kaynak kabul etmediği için hepsi "Manuel" ve
 * aktarım günü tarihli açıldı. Bu düzeltme:
 *   - kaynağı `campaign_sheet` ("Kampanya form verisi Exceli") yapar,
 *   - lead tarihini nottaki form tarihine çeker (Excel'de saat yok: yerel 12:00),
 *   - temas geçmişini "bilinmiyor" işaretler (eski kayıt),
 *   - bu aktarımda açılan kişi kaydının tarihini en eski lead'inin tarihine çeker.
 * Sahibe, aşamaya, nota ve işlem günlüğüne dokunmaz; bildirim ve reklam sinyali üretmez. Aşama geçmişi yalnız
 * eklemelidir (`lead_stage_events_append_only`): "Yeni" olayının tarihi aktarım günü olarak kalır, yani lead'in bu
 * aşamadaki süresi programa girdiği günden sayılır.
 * Aday: Manuel, ortak havuzda, Yeni aşamasında, notu aktarım başlığıyla başlayan, silinmemiş, test olmayan lead.
 * Geri alma: `data_checkpoints` geri yükleme noktası. Kişisel veri yazdırılmaz.
 */
import type { Db } from "../modules/shared/db";
import { DEFAULT_TIME_ZONE } from "../modules/sales-pipeline/domain";
import { captureLeads, diffSnapshots, saveCheckpoint } from "./checkpoints";

/** Toplu aktarımın her lead notuna yazdığı ilk satırın başı. */
export const CAMPAIGN_SHEET_NOTE_PREFIX = "Form tablosundan aktarıldı";
export const CAMPAIGN_SHEET_SOURCE = "campaign_sheet";
const FORM_DATE = /Form tarihi: (\d{2})\.(\d{2})\.(\d{4})/;

export interface CampaignSheetCandidate {
  id: string;
  /** Nottaki form tarihi (YYYY-MM-DD); okunamadıysa null. */
  formDay: string | null;
  createdAt: Date;
}

/** Nottaki "Form tarihi: GG.AA.YYYY" → "YYYY-MM-DD"; geçersiz takvim günü null. */
export function formDayFromNotes(notes: string): string | null {
  const m = FORM_DATE.exec(notes);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** Yalnız okur. `since`: aktarım gününün başı; daha eski lead aday değildir. */
export async function findCampaignSheetLeads(db: Db, since: Date): Promise<CampaignSheetCandidate[]> {
  const rows = await db.query<{ id: string; notes: string; created_at: Date | string }>(
    `SELECT l.id, l.notes, l.created_at
       FROM leads l
      WHERE l.source = 'manual' AND l.assigned_user_id IS NULL AND l.current_stage = 'NEW'
        AND NOT l.is_test AND l.deleted_at IS NULL
        AND l.created_at >= $1 AND left(l.notes, ${CAMPAIGN_SHEET_NOTE_PREFIX.length}) = $2
      ORDER BY l.created_at, l.id`,
    [since, CAMPAIGN_SHEET_NOTE_PREFIX],
  );
  return rows.map((r) => ({ id: r.id, formDay: formDayFromNotes(r.notes), createdAt: new Date(r.created_at) }));
}

export interface CampaignSheetResult {
  updated: number;
  persons: number;
  checkpointId: string;
}

/**
 * Tek transaction'da yazar ve geri yükleme noktası açar. Form tarihi okunamayan ya da gelecekte kalan aday varsa
 * hiçbir şey yazmadan fırlatır. Yeniden çalışırsa düzeltilen lead artık aday değildir (kaynağı değişti).
 */
export async function applyCampaignSheetFix(
  db: Db,
  candidates: readonly CampaignSheetCandidate[],
  opts: { now: Date; createdBy: string; timeZone?: string },
): Promise<CampaignSheetResult> {
  const today = opts.now.toISOString().slice(0, 10);
  const bad = candidates.filter((c) => !c.formDay || c.formDay > today);
  if (bad.length) throw new Error(`Form tarihi okunamayan ya da gelecekte kalan ${bad.length} lead var; yazılmadı.`);
  const ids = candidates.map((c) => c.id);
  const days = candidates.map((c) => c.formDay!);
  const tz = opts.timeZone ?? DEFAULT_TIME_ZONE;
  const before = await captureLeads(db, ids);
  const persons = await db.transaction(async (tx) => {
    // Yerel öğlen: gün, saat dilimi ne olursa olsun Excel'deki günle aynı görünür.
    await tx.query(
      `UPDATE leads l
          SET source = $4, created_at = (x.day::date + time '12:00') AT TIME ZONE $3,
              contact_history_unknown = true, updated_at = $5
         FROM unnest($1::uuid[], $2::text[]) AS x(id, day)
        WHERE l.id = x.id AND l.source = 'manual'`,
      [ids, days, tz, CAMPAIGN_SHEET_SOURCE, opts.now],
    );
    // Kişi bu aktarımda açıldıysa (bütün lead'leri bu kümede) tarihi en eski lead'ine çekilir.
    const p = await tx.query<{ id: string }>(
      `UPDATE persons p SET created_at = m.first_at
         FROM (SELECT person_id, min(created_at) AS first_at FROM leads WHERE id = ANY($1::uuid[]) GROUP BY person_id) m
        WHERE p.id = m.person_id AND p.created_at > m.first_at
          AND NOT EXISTS (SELECT 1 FROM leads o WHERE o.person_id = p.id AND NOT (o.id = ANY($1::uuid[])))
      RETURNING p.id`,
      [ids],
    );
    return p.length;
  });
  const cp = await saveCheckpoint(db, {
    label: "Kampanya form verisi Exceli: kaynak ve form tarihi",
    source: "campaign_sheet_fix",
    createdBy: opts.createdBy,
    createdAt: opts.now,
    leadIds: ids,
    ops: diffSnapshots(before, await captureLeads(db, ids)),
    extra: { updated: ids.length, persons },
  });
  return { updated: ids.length, persons, checkpointId: cp.id };
}
