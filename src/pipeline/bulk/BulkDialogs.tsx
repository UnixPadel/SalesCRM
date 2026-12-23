import { useState, type ReactNode } from "react";
import { Button, Field, Icon, Modal, Skeleton } from "../../components/ui";
import { useLang } from "../../i18n";
import type {
  BulkSkippedDto,
  BulkStageBody,
  BulkStatusBody,
  ReferenceDto,
  StageCodeDto,
} from "../../modules/sales-pipeline/api/dto";
import { useCrm } from "../../state/CrmContext";
import { stageLook, statusLook } from "../choiceLook";
import { useErrorText, useReference, useTeamNames } from "../hooks";
import { OwnerOptions } from "../ownerGroups";
import { LostDialog } from "../StageDialogs";
import { TonePill } from "../ToneMenu";
import { useAwayLabel } from "../vacation";
import type { BulkOp } from "./BulkBar";
import {
  previewStage,
  previewStatus,
  skippedByReason,
  type BulkLead,
  type BulkOutcome,
  type StatusPreview,
} from "./selection";

/** Onaylanan işlem. */
export type BulkRequest =
  | { kind: "stage"; body: Omit<BulkStageBody, "leadIds"> }
  | { kind: "status"; body: Omit<BulkStatusBody, "leadIds"> }
  | { kind: "assign"; toUserId: string | null };

/** Bir nedende yazılan en çok ad; gerisi sayı olarak. */
const NAMES_MAX = 10;

function Progress({ done, total }: { done: number; total: number }) {
  const { t } = useLang();
  return (
    <div className="bulk-progress" role="status">
      <span>{t("bulk.running", { done, total })}</span>
      <progress value={done} max={total} aria-hidden="true" />
    </div>
  );
}

/** Aşama işlemlerinin özeti: kaç lead değişecek, kaçı neden atlanacak, kaçı satışçıya geçecek. */
function StageSummary({
  leads,
  target,
  stages,
}: {
  leads: readonly BulkLead[];
  target: StageCodeDto;
  stages: ReferenceDto["stages"];
}) {
  const { t } = useLang();
  const { isAdmin } = useCrm();
  const p = previewStage(leads, target, stages, isAdmin);
  return (
    <ul className="bulk-summary" aria-live="polite">
      <li>
        <strong>{p.go.length ? t("bulk.will", { n: p.go.length }) : t("bulk.nothing")}</strong>
      </li>
      {p.closed > 0 && <li>{t("bulk.willSkipClosed", { n: p.closed })}</li>}
      {p.ahead > 0 && <li>{t("bulk.willSkipAhead", { n: p.ahead })}</li>}
      {p.claimed > 0 && <li>{t("bulk.willClaim", { n: p.claimed })}</li>}
      {p.noContact > 0 && <li>{t("bulk.willSkipNoContact", { n: p.noContact })}</li>}
    </ul>
  );
}

/** Müşteri durumu işleminin özeti: kaç lead değişecek, kaçı aşama da değiştirecek, kaçı neden atlanacak. */
function StatusSummary({ preview: p }: { preview: StatusPreview }) {
  const { t } = useLang();
  const { stageName } = useReference();
  return (
    <ul className="bulk-summary" aria-live="polite">
      <li>
        <strong>{p.go.length ? t("bulk.will", { n: p.go.length }) : t("bulk.nothing")}</strong>
      </li>
      {p.target && <li>{t("bulk.willMove", { n: p.moved, stage: stageName(p.target) })}</li>}
      {p.same > 0 && <li>{t("bulk.willSkipSameStatus", { n: p.same })}</li>}
      {p.claimed > 0 && <li>{t("bulk.willClaim", { n: p.claimed })}</li>}
      {p.noContact > 0 && <li>{t("bulk.willSkipNoContact", { n: p.noContact })}</li>}
    </ul>
  );
}

/** Onay penceresi: işleme göre neden, aşama ya da kişi sorar. */
export function BulkConfirm({
  op,
  leads,
  progress,
  error,
  onCancel,
  onConfirm,
}: {
  op: BulkOp;
  leads: readonly BulkLead[];
  /** İşlem sürüyorsa işlenen lead sayısı. */
  progress: number | null;
  error: unknown;
  onCancel: () => void;
  onConfirm: (r: BulkRequest) => void;
}) {
  const { t } = useLang();
  const { isAdmin } = useCrm();
  const { ref, error: refError, stageName } = useReference();
  const { team } = useTeamNames();
  const awayLabel = useAwayLabel();
  const errText = useErrorText();
  const [status, setStatus] = useState("");
  const [to, setTo] = useState("");
  const busy = progress !== null;
  const cancel = () => !busy && onCancel();
  const foot = (
    <>
      {busy && <Progress done={progress} total={leads.length} />}
      {!!error && (
        <p className="field-err" role="alert">
          {errText(error)}
        </p>
      )}
    </>
  );

  if (op.kind === "assign") {
    const same = to ? leads.filter((l) => (l.ownerId ?? "pool") === to).length : 0;
    return (
      <Modal title={t("bulk.assign")} onClose={cancel} width={460}>
        <Field label={t("bulk.assignTo")}>
          <select value={to} disabled={busy} onChange={(e) => setTo(e.target.value)}>
            <option value="">{t("common.choose")}</option>
            <option value="pool">{t("common.pool")}</option>
            <OwnerOptions team={team} label={(m) => awayLabel(m.id, m.name)} />
          </select>
        </Field>
        <ul className="bulk-summary" aria-live="polite">
          <li>
            <strong>{t(leads.length > same ? "bulk.will" : "bulk.nothing", { n: leads.length - same })}</strong>
          </li>
          {same > 0 && <li>{t("bulk.willSkipSame", { n: same })}</li>}
        </ul>
        {foot}
        <Actions
          busy={busy}
          disabled={!to || leads.length === same}
          label={t("bulk.assign")}
          onCancel={cancel}
          onConfirm={() => onConfirm({ kind: "assign", toUserId: to === "pool" ? null : to })}
        />
      </Modal>
    );
  }

  if (!ref) {
    return (
      <Modal title={t(`bulk.${op.kind}`)} onClose={onCancel}>
        {refError ? (
          <p className="field-err" role="alert">
            {errText(refError)}
          </p>
        ) : (
          <Skeleton h={160} />
        )}
      </Modal>
    );
  }

  if (op.kind === "status") {
    const next = op.status;
    const preview = previewStatus(leads, next, ref.contactRules, isAdmin);
    const summary = (
      <>
        <Chosen label={t("customerStatus.label")}>
          <TonePill look={statusLook(next)}>{t(`customerStatus.${next ?? "none"}`)}</TonePill>
        </Chosen>
        <StatusSummary preview={preview} />
      </>
    );
    // "İlgisiz" açık lead'i Kaybedildi yapar: neden ve açıklama sorulur, geçen lead'lerin hepsine yazılır.
    if (next && preview.target === "LOST") {
      return (
        <LostDialog
          reasons={ref.lostReasons}
          initialReason={ref.contactRules.statusLostReasons[next]}
          noteOptional={isAdmin}
          title={t("bulk.status")}
          lede={summary}
          confirmLabel={t("bulk.lost")}
          saving={busy}
          extra={foot}
          onCancel={cancel}
          onConfirm={(b) =>
            onConfirm({
              kind: "status",
              body: { status: next, lostReasonCode: b.lostReasonCode ?? null, lostNote: b.lostNote ?? null },
            })
          }
        />
      );
    }
    return (
      <Modal title={t("bulk.status")} onClose={cancel} width={460}>
        {summary}
        {foot}
        <Actions
          busy={busy}
          disabled={!preview.go.length}
          label={t("bulk.status")}
          onCancel={cancel}
          onConfirm={() => onConfirm({ kind: "status", body: { status: next } })}
        />
      </Modal>
    );
  }

  if (op.kind === "lost") {
    return (
      <LostDialog
        reasons={ref.lostReasons}
        noteOptional={isAdmin}
        title={t("bulk.lost")}
        lede={
          <>
            <StageSummary leads={leads} target="LOST" stages={ref.stages} />
            <p className="lede">{t("bulk.lostHint")}</p>
          </>
        }
        confirmLabel={t("bulk.lost")}
        saving={busy}
        extra={foot}
        onCancel={cancel}
        onConfirm={(b) =>
          onConfirm({
            kind: "stage",
            body: { target: "LOST", lostReasonCode: b.lostReasonCode ?? null, lostNote: b.lostNote ?? null },
          })
        }
      />
    );
  }

  const { target } = op;
  // Lead'i Üzerinde çalışılıyor yapan durumlar; tekli penceredeki listeyle aynı.
  const statuses = ref.customerStatuses
    .map((s) => s.code)
    .filter((c) => ref.contactRules.statusStages[c] === "QUALIFIED");
  const chosen = statuses.includes(status) ? status : (statuses[0] ?? "");
  return (
    <Modal title={t("bulk.stage")} onClose={cancel} width={460}>
      <Chosen label={t("bulk.target")}>
        <TonePill look={stageLook(target)}>{stageName(target)}</TonePill>
      </Chosen>
      {target === "QUALIFIED" && (
        <fieldset className="tone-choices">
          <legend className="field-l">{t("customerStatus.label")}</legend>
          {statuses.map((c) => (
            <label key={c} className={`btn tone-opt fill-${statusLook(c).fill}`}>
              <input
                type="radio"
                name="bulk-status"
                checked={chosen === c}
                disabled={busy}
                onChange={() => setStatus(c)}
              />
              <Icon name={statusLook(c).icon} /> <span>{t(`customerStatus.${c}`)}</span>
            </label>
          ))}
        </fieldset>
      )}
      <StageSummary leads={leads} target={target} stages={ref.stages} />
      {target === "PROPOSAL" && <p className="lede">{t("bulk.noAmount")}</p>}
      {foot}
      <Actions
        busy={busy}
        disabled={!previewStage(leads, target, ref.stages, isAdmin).go.length}
        label={t("bulk.stage")}
        onCancel={cancel}
        onConfirm={() =>
          onConfirm({
            kind: "stage",
            body: { target, ...(target === "QUALIFIED" && chosen ? { customerStatus: chosen } : {}) },
          })
        }
      />
    </Modal>
  );
}

/** Menüde seçilen değer, kendi rengi ve simgesiyle. */
const Chosen = ({ label, children }: { label: string; children: ReactNode }) => (
  <p className="bulk-chosen">
    <span className="field-l">{label}</span> {children}
  </p>
);

function Actions({
  busy,
  disabled,
  label,
  onCancel,
  onConfirm,
}: {
  busy: boolean;
  disabled: boolean;
  label: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useLang();
  return (
    <div className="modal-actions">
      <Button disabled={busy} onClick={onCancel}>
        {t("common.cancel")}
      </Button>
      <Button variant="pri" loading={busy} disabled={disabled} onClick={onConfirm}>
        {label}
      </Button>
    </div>
  );
}

function SkippedList({ skipped, leads }: { skipped: readonly BulkSkippedDto[]; leads: readonly BulkLead[] }) {
  const { t } = useLang();
  // Toplu işlemin kendi kısa nedeni yoksa tekli işlemin hata metni.
  const why = (code: string) => {
    const own = t(`bulk.why.${code}`);
    return own === `bulk.why.${code}` ? t(`err.${code}`) : own;
  };
  return (
    <ul className="bulk-skipped">
      {skippedByReason(skipped, leads).map((g) => (
        <li key={g.code}>
          <strong>{why(g.code)}</strong>
          <span>
            {g.names.slice(0, NAMES_MAX).join(", ")}
            {g.names.length > NAMES_MAX && ` ${t("bulk.more", { n: g.names.length - NAMES_MAX })}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

const Line = ({ tone, icon, children }: { tone: "ok" | "warn" | "bad"; icon: string; children: ReactNode }) => (
  <p className={`bulk-line is-${tone}`}>
    <Icon name={icon} size={18} /> <span>{children}</span>
  </p>
);

/** Sonuç penceresi: ne değişti, ne atlandı, "Geri al". Kullanıcı kapatana kadar açık kalır. */
export function BulkResult({
  request,
  leads,
  outcome,
  undone,
  undoLeft,
  progress,
  error,
  onUndo,
  onClose,
}: {
  request: BulkRequest;
  leads: readonly BulkLead[];
  outcome: BulkOutcome;
  /** Geri alma yapıldıysa sonucu. */
  undone: BulkOutcome | null;
  /** Hâlâ geri alınabilecek lead sayısı. */
  undoLeft: number;
  progress: number | null;
  error: unknown;
  onUndo: () => void;
  onClose: () => void;
}) {
  const { t } = useLang();
  const { stageName } = useReference();
  const { nameOf } = useTeamNames();
  const errText = useErrorText();
  const busy = progress !== null;
  const n = outcome.done.length;
  const doneText =
    request.kind === "stage"
      ? t("bulk.done.stage", { n, stage: stageName(request.body.target) })
      : request.kind === "status"
        ? t("bulk.done.status", { n, status: t(`customerStatus.${request.body.status ?? "none"}`) })
        : request.toUserId === null
          ? t("bulk.done.pool", { n })
          : t("bulk.done.assign", { n, name: nameOf(request.toUserId) });
  return (
    <Modal
      title={t("bulk.result")}
      onClose={() => !busy && onClose()}
      width={480}
      footer={
        <>
          {undoLeft > 0 && (
            <Button icon="reset" loading={busy} onClick={onUndo}>
              {t("contact.undo")}
            </Button>
          )}
          <Button variant="pri" disabled={busy} onClick={onClose}>
            {t("common.close")}
          </Button>
        </>
      }
    >
      <div className="bulk-result" role="status">
        <Line tone={n ? "ok" : "warn"} icon={n ? "checkCircle" : "info"}>
          {n ? doneText : t("bulk.done.none")}
        </Line>
        {outcome.missing > 0 && (
          <Line tone="bad" icon="warn">
            {t("bulk.broken", { n: outcome.missing })}
          </Line>
        )}
        {outcome.skipped.length > 0 && (
          <>
            <Line tone="warn" icon="info">
              {t("bulk.skipped", { n: outcome.skipped.length })}
            </Line>
            <SkippedList skipped={outcome.skipped} leads={leads} />
          </>
        )}
        {undoLeft > 0 && !busy && <p className="muted">{t("bulk.undoHint")}</p>}
        {undone && (
          <>
            <Line tone={undone.done.length ? "ok" : "warn"} icon="reset">
              {t("bulk.undone", { n: undone.done.length })}
            </Line>
            {undone.skipped.length > 0 && (
              <>
                <Line tone="warn" icon="info">
                  {t("bulk.undoSkipped", { n: undone.skipped.length })}
                </Line>
                <SkippedList skipped={undone.skipped} leads={leads} />
              </>
            )}
            {undone.missing > 0 && (
              <Line tone="bad" icon="warn">
                {t("bulk.broken", { n: undone.missing })}
              </Line>
            )}
          </>
        )}
      </div>
      {busy && <Progress done={progress} total={undoLeft} />}
      {!!error && (
        <p className="field-err" role="alert">
          {errText(error)}
        </p>
      )}
    </Modal>
  );
}
