import { useState, type FormEvent, type ReactNode } from "react";
import { Button, Field, Icon, StatusTag, fmtDate, relDays } from "../components/ui";
import { useLang } from "../i18n";
import type {
  ActivityDto,
  ActivityTypeDto,
  AddActivityBody,
  FollowUpDto,
  TodayItemDto,
} from "../modules/sales-pipeline/api/dto";
import { navigate } from "../router";
import { useErrorText } from "./hooks";
import { pipelineApi } from "./api";
import { useCrm } from "../state/CrmContext";

/** Aktivite parçaları (Faz 6a): satır, ekleme formu, tür simgeleri. Detay sayfası ve "Bugün" paylaşır. */

/** Planlayıcı ve "Bugün" tür çipleri: önce beş temas kanalı (Faz 7g), sonra yalnız planlanan iki tür. */
export const ACTIVITY_TYPES: readonly ActivityTypeDto[] = [
  "call",
  "whatsapp",
  "email",
  "meeting",
  "other",
  "proposal_sent",
  "site_visit",
];

export const ACTIVITY_ICON: Record<ActivityTypeDto, string> = {
  call: "phone",
  whatsapp: "chat",
  email: "mail",
  meeting: "users",
  other: "dots",
  proposal_sent: "file",
  site_visit: "pin",
};

export type DueState = "overdue" | "today" | "upcoming";

/** Tarayıcının takvim gününe göre: dün ve öncesi gecikmiş, bugün bugün, sonrası yaklaşan. */
export function dueState(iso: string, now = Date.now()): DueState {
  const d = new Date(iso);
  const n = new Date(now);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = day(d) - day(n);
  return diff < 0 ? "overdue" : diff === 0 ? "today" : "upcoming";
}

export function ActivityItem({
  a,
  lead,
  canEdit,
  onToggle,
  onDelete,
  onEdit,
  onComplete,
  lastLabel,
  select,
  now,
}: {
  a: ActivityDto;
  /** "Bugün" sayfasında: hangi lead'in işi; detayda verilmez. */
  lead?: TodayItemDto["lead"];
  canEdit: boolean;
  onToggle: (done: boolean) => void;
  onDelete?: () => void;
  /** Açık işi düzenle (tür, konu, vade, not); `canEdit` ile birlikte görünür. */
  onEdit?: () => void;
  /** Faz 7g: açık işi "Temas kaydet" diyaloğunda tamamla (onay kutusu yerine 44 px "Tamamla…"). */
  onComplete?: () => void;
  /** Lead'in son temas sonucu ("Son: Dönüş bekleniyor"). */
  lastLabel?: string;
  /** Toplu işlem kutucuğu (2026-12-22, "Bugün"); verilmezse çizilmez. */
  select?: ReactNode;
  now: number;
}) {
  const { t } = useLang();
  const done = a.doneAt !== null;
  const state = done ? "done" : dueState(a.dueAt, now);
  const completeMode = !done && !!onComplete;
  return (
    <div className={`arow is-${state}`}>
      {select}
      {!completeMode && (
        <label className="arow-check" title={done ? t("activity.markOpen") : t("activity.markDone")}>
          <input type="checkbox" checked={done} disabled={!canEdit} onChange={() => onToggle(!done)} />
          <span className="sr-only">{a.subject}</span>
        </label>
      )}
      <span className="arow-ic" aria-hidden="true">
        <Icon name={ACTIVITY_ICON[a.type]} />
      </span>
      <div className="arow-main">
        <div className="arow-title">
          <span className={done ? "done" : ""}>{a.subject}</span>
          <span className="tag tag-neutral">{t(`activity.type.${a.type}`)}</span>
          {a.autoCreated && <span className="tag">{t("activity.auto")}</span>}
        </div>
        {a.notes && <p className="arow-notes">{a.notes}</p>}
        {lead && (
          <button className="dealref" type="button" onClick={() => navigate("lead", undefined, lead.id)}>
            <Icon name="user" size={14} /> {lead.fullName}
            {lead.company && <span className="muted"> · {lead.company}</span>}
          </button>
        )}
        {lastLabel && <span className="tag tag-neutral">{lastLabel}</span>}
      </div>
      <div className="arow-due">
        {!done && state !== "upcoming" && (
          <StatusTag tone={state === "overdue" ? "bad" : "ok"} icon={state === "overdue" ? "alarm" : "clock"}>
            {state === "overdue" ? t("activity.overdue") : t("activity.today")} · {relDays(a.dueAt)}
          </StatusTag>
        )}
        <time dateTime={a.dueAt}>{fmtDate(a.dueAt, true)}</time>
        {completeMode && canEdit && (
          <Button
            size="md"
            variant="pri"
            className="hit"
            onClick={onComplete}
            aria-label={t("contact.completeFor", { subject: a.subject, name: lead?.fullName ?? "" })}
          >
            {t("contact.complete")}
          </Button>
        )}
        {canEdit && onEdit && !done && (
          <button className="btn btn-ghost btn-sm" type="button" onClick={onEdit} aria-label={t("activity.edit.title")}>
            <Icon name="edit" size={14} />
          </button>
        )}
        {canEdit && onDelete && (
          <button className="btn btn-ghost btn-sm" type="button" onClick={onDelete} aria-label={t("activity.delete")}>
            <Icon name="trash" size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

/** Zincirdeki sonraki hatırlatmanın adı: "14. gün hatırlatması", "4. saat hatırlatması", "Yeniden iletişim · 30. gün". */
export function followUpLabel(
  f: Pick<FollowUpDto, "source" | "hours">,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  if (f.source === "lost") return t("followUp.lost", { n: Math.round(f.hours / 24) });
  return f.hours % 24 === 0 ? t("followUp.noReply", { n: f.hours / 24 }) : t("followUp.noReplyHours", { n: f.hours });
}

const pad = (n: number) => String(n).padStart(2, "0");
/** `datetime-local` biçimi (yerel saat). */
const localInput = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Yarın 09:00, `datetime-local` biçiminde (yerel saat). */
function defaultDue(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return localInput(d);
}

export function AddActivityForm({
  leadId,
  onAdded,
  startOpen = false,
  onCancel,
  followUp,
}: {
  leadId: string;
  onAdded: (a: ActivityDto) => void;
  /** Form düğme olmadan açık başlar (pencere içinde kullanım). */
  startOpen?: boolean;
  onCancel?: () => void;
  /**
   * Zincir tarihini değiştirme kipi (2026-12-07): tarih zincirin sonraki adımıyla dolu gelir, not zorunludur; kaydedilen
   * iş o tarihe kadar zinciri durdurur.
   */
  followUp?: FollowUpDto | null | undefined;
}) {
  const { t } = useLang();
  const { toast, isAdmin } = useCrm();
  const errText = useErrorText();
  const [open, setOpen] = useState(startOpen);
  const [type, setType] = useState<ActivityTypeDto>("call");
  const [subject, setSubject] = useState("");
  const [due, setDue] = useState(() => (followUp ? localInput(new Date(followUp.at)) : defaultDue()));
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [noteErr, setNoteErr] = useState("");

  if (!open) {
    return (
      <Button icon="plus" onClick={() => setOpen(true)}>
        {t("activity.add")}
      </Button>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const dueAt = new Date(due);
    if (Number.isNaN(dueAt.getTime())) return setErr(t("err.activity.due_required"));
    // Yönetici muaf (2026-12-11).
    if (followUp && !isAdmin && !notes.trim()) return setNoteErr(t("err.activity.note_required"));
    setSaving(true);
    setErr("");
    setNoteErr("");
    try {
      const body: AddActivityBody = {
        type,
        subject: subject.trim() || (followUp ? t("followUp.subject") : ""),
        dueAt: dueAt.toISOString(),
        notes: notes.trim(),
        ...(followUp ? { replacesFollowUp: true } : {}),
      };
      const a = await pipelineApi.addActivity(leadId, body);
      toast(t(followUp ? "followUp.saved" : "activity.added"));
      setSubject("");
      setNotes("");
      setDue(defaultDue());
      setOpen(false);
      onAdded(a);
    } catch (ex) {
      setErr(errText(ex));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="act-form" onSubmit={submit} aria-label={t(followUp ? "followUp.change" : "activity.add")}>
      {followUp && (
        <p className="muted wide">
          {t("followUp.chainNow", { d: `${followUpLabel(followUp, t)} · ${fmtDate(followUp.at, true)}` })}.{" "}
          {t("followUp.paused")}
        </p>
      )}
      <Field label={t("activity.type")}>
        <select value={type} onChange={(e) => setType(e.target.value as ActivityTypeDto)}>
          {ACTIVITY_TYPES.map((k) => (
            <option key={k} value={k}>
              {t(`activity.type.${k}`)}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t("activity.due")} error={err} errorId="act-due-err">
        <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} required />
      </Field>
      <div className="wide">
        <Field label={t("activity.subject")}>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={followUp ? t("followUp.subject") : t(`activity.type.${type}`)}
            maxLength={200}
          />
        </Field>
      </div>
      <div className="wide">
        {followUp ? (
          <Field label={t("followUp.note")} error={noteErr} errorId="act-note-err">
            <textarea
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                if (noteErr && e.target.value.trim()) setNoteErr("");
              }}
              rows={2}
              maxLength={4000}
              aria-required={!isAdmin}
              placeholder={t("followUp.notePh")}
            />
          </Field>
        ) : (
          <Field label={t("activity.notes")}>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={4000} />
          </Field>
        )}
      </div>
      <div className="modal-actions wide">
        <Button onClick={onCancel ?? (() => setOpen(false))}>{t("common.cancel")}</Button>
        <Button variant="pri" icon="calendar" loading={saving} type="submit">
          {t("activity.save")}
        </Button>
      </div>
    </form>
  );
}

/**
 * Lead sayfasında zincirin sonraki hatırlatması (2026-12-07): açık iş yokken görünür; "Takip tarihini değiştir" not
 * zorunlu formu açar, kaydedilen iş o tarihe kadar zinciri durdurur.
 */
export function FollowUpRow({
  leadId,
  followUp,
  canEdit,
  onChanged,
}: {
  leadId: string;
  followUp: FollowUpDto;
  canEdit: boolean;
  onChanged: () => void;
}) {
  const { t } = useLang();
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <AddActivityForm
        leadId={leadId}
        startOpen
        followUp={followUp}
        onCancel={() => setEditing(false)}
        onAdded={() => {
          setEditing(false);
          onChanged();
        }}
      />
    );
  }
  return (
    <div className="alist">
      <div className="arow is-upcoming">
        <span className="arow-ic" aria-hidden="true">
          <Icon name="bell" />
        </span>
        <div className="arow-main">
          <div className="arow-title">
            <span>{followUpLabel(followUp, t)}</span>
            <span className="tag">{t("activity.auto")}</span>
          </div>
          <p className="arow-notes">{t("followUp.hint")}</p>
        </div>
        <div className="arow-due">
          <time dateTime={followUp.at}>{fmtDate(followUp.at, true)}</time>
          {canEdit && (
            <Button size="sm" icon="calendar" onClick={() => setEditing(true)}>
              {t("followUp.change")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
