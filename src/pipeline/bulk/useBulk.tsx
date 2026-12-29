import { useMemo, useState, type ReactNode } from "react";
import type { BulkResultDto, BulkStageDoneDto } from "../../modules/sales-pipeline/api/dto";
import { useCrm } from "../../state/CrmContext";
import { pipelineApi } from "../api";
import { BulkBar, type BulkOp } from "./BulkBar";
import { BulkConfirm, BulkResult, type BulkRequest } from "./BulkDialogs";
import {
  BULK_ASSIGN_CHUNK,
  checkState,
  runChunks,
  toggleIds,
  uniqueLeads,
  type BulkLead,
  type BulkOutcome,
} from "./selection";

/** `/bulk/undo` ve `/bulk/assign` yalnız kimlik döner; parça toplayıcısının biçimine çevrilir. */
const idsOnly = (r: BulkResultDto) => ({
  done: r.done.map((leadId): BulkStageDoneDto => ({ leadId, changeId: "" })),
  skipped: r.skipped,
});

/** Yanıtı alınan (değişen ya da atlanan) lead'ler çıkınca kalanlar. */
const without = <T extends { leadId: string }>(items: readonly T[], r: BulkOutcome): T[] => {
  const seen = new Set([...r.done, ...r.skipped].map((x) => x.leadId));
  return items.filter((x) => !seen.has(x.leadId));
};

/** İşlem numarası: 50'şerlik parçaların hepsi aynı numarayla gider, günlükte tek satır olur. */
const newBatch = (): { batchId?: string } =>
  // Güvenli olmayan adreste (http) tarayıcı bu işlevi vermez; o zaman numarayı sunucu parça başına üretir.
  typeof crypto.randomUUID === "function" ? { batchId: crypto.randomUUID() } : {};

interface Finished {
  request: BulkRequest;
  leads: BulkLead[];
  outcome: BulkOutcome;
  undoable: BulkStageDoneDto[];
  undone: BulkOutcome | null;
}

export interface Bulk {
  /** Ekrandaki seçili lead'ler. */
  selected: ReadonlySet<string>;
  toggle: (ids: readonly string[], on: boolean) => void;
  /** Çubuk ve pencereler. */
  node: ReactNode;
}

/**
 * Toplu işlem (2026-12-22): seçim, alttaki çubuk, onay ve sonuç pencereleri. Bugün ve Lead Listesi aynı kancayı
 * kullanır. `rows` ekranda duran ve üzerinde işlem yetkisi olan lead'lerdir; seçim her zaman onlarla kesişir.
 */
export function useBulk({
  rows,
  page = [],
  onChanged,
}: {
  rows: readonly BulkLead[];
  /** Sayfalı listede ekrandaki sayfa: hepsi seçilince öteki sayfalar için "tamamını seç" önerilir. */
  page?: readonly string[];
  /** Bir şey değişti: liste yeniden yüklensin. */
  onChanged: () => void;
}): Bulk {
  const { isAdmin, isViewer } = useCrm();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  // Pencere açılınca seçim donar: arkada liste yenilense de onaylanan lead'ler değişmez.
  const [form, setForm] = useState<{ op: BulkOp; leads: BulkLead[] } | null>(null);
  const [finished, setFinished] = useState<Finished | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);

  const all = useMemo(() => uniqueLeads(rows), [rows]);
  const leads = useMemo(() => all.filter((l) => picked.has(l.id)), [all, picked]);
  const selected = useMemo<ReadonlySet<string>>(() => new Set(leads.map((l) => l.id)), [leads]);
  // Ekrandan çıkmış eski seçim, yeni bir işaretlemede geri gelmesin: görünen seçimin üstüne yazılır.
  const toggle = (ids: readonly string[], on: boolean) => setPicked(toggleIds(selected, ids, on));

  const open = (op: BulkOp) => {
    setError(null);
    setForm({ op, leads });
  };

  const run = async (request: BulkRequest) => {
    if (!form) return;
    const ids = form.leads.map((l) => l.id);
    const batch = newBatch();
    setProgress(0);
    setError(null);
    try {
      const outcome =
        request.kind === "stage"
          ? await runChunks(
              ids,
              (part) => pipelineApi.bulkStage({ ...request.body, ...batch, leadIds: part }),
              setProgress,
            )
          : request.kind === "status"
            ? await runChunks(
                ids,
                (part) => pipelineApi.bulkStatus({ ...request.body, ...batch, leadIds: part }),
                setProgress,
              )
            : // Sorumlu değişimi olabildiğince tek istektir: kişi istek başına tek özet bildirim alır.
              await runChunks(
                ids,
                async (part) =>
                  idsOnly(await pipelineApi.bulkAssign({ ...batch, leadIds: part, toUserId: request.toUserId })),
                setProgress,
                BULK_ASSIGN_CHUNK,
              );
      // Yarıda kaldıysa sonucu bilinmeyenler seçili kalır; yeniden denemek zararsızdır (değişmiş olan atlanır).
      setPicked(
        new Set(
          without(
            ids.map((leadId) => ({ leadId })),
            outcome,
          ).map((x) => x.leadId),
        ),
      );
      setFinished({
        request,
        leads: form.leads,
        outcome,
        undoable: request.kind === "assign" ? [] : outcome.done,
        undone: null,
      });
      setForm(null);
    } catch (e) {
      setError(e);
    } finally {
      setProgress(null);
      // Hata da olsa sunucu değişikliği yapmış, yalnız yanıt gelmemiş olabilir.
      onChanged();
    }
  };

  const undo = async () => {
    if (!finished) return;
    const batch = newBatch();
    setProgress(0);
    setError(null);
    try {
      const undone = await runChunks(
        finished.undoable,
        async (part) => idsOnly(await pipelineApi.bulkUndo({ ...batch, items: part })),
        setProgress,
      );
      setFinished({ ...finished, undone, undoable: without(finished.undoable, undone) });
    } catch (e) {
      setError(e);
    } finally {
      setProgress(null);
      onChanged();
    }
  };

  const offerAll = checkState(selected, page) === "all" && all.length > leads.length;
  return {
    selected,
    toggle,
    node: isViewer ? null : (
      <>
        {leads.length > 0 && (
          <BulkBar
            count={leads.length}
            offerAll={offerAll ? all.length : null}
            canAssign={isAdmin}
            onAll={() => setPicked(new Set(all.map((l) => l.id)))}
            onOp={open}
            onClear={() => setPicked(new Set())}
          />
        )}
        {form && (
          <BulkConfirm
            op={form.op}
            leads={form.leads}
            progress={progress}
            error={error}
            onCancel={() => setForm(null)}
            onConfirm={(r) => void run(r)}
          />
        )}
        {finished && (
          <BulkResult
            request={finished.request}
            leads={finished.leads}
            outcome={finished.outcome}
            undone={finished.undone}
            undoLeft={finished.undoable.length}
            progress={progress}
            error={error}
            onUndo={() => void undo()}
            onClose={() => {
              setFinished(null);
              setError(null);
            }}
          />
        )}
      </>
    ),
  };
}
