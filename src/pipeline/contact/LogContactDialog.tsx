import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button, Icon, Modal, Skeleton, fmtDate } from "../../components/ui";
import { localeOf, useLang } from "../../i18n";
import type { ActivityOutcomeDto, ActivityTypeDto } from "../../modules/sales-pipeline/api/dto";
import type { ContactFormDto, LogContactResultDto } from "../../modules/sales-pipeline/api/dto.contact";
import { useCrm } from "../../state/CrmContext";
import { ACTIVITY_ICON } from "../activityBits";
import { uploadAll } from "../attachments/attachmentApi";
import { FilePicker } from "../attachments/FilePicker";
import { useErrorText, useNow, useReference } from "../hooks";
import { contactApi } from "./contactApi";
import {
  buildBody,
  changeChannel,
  effectiveTarget,
  evidenceRule,
  initialState,
  nextBlocked,
  parkedDue,
  pickPlan,
  retarget,
  saveBlockers,
  setStatus,
  showsReplied,
  showsStatus,
  stageChoice,
  toLocalInput,
  type DialogState,
} from "./dialogState";
import { pickOutcome, pickReply, replyChoice, type ReplyChoice } from "./replyChoice";

const REPLY_CHOICES: readonly ReplyChoice[] = ["interested", "not_interested"];
const HIDDEN_OUTCOMES: readonly ActivityOutcomeDto[] = ["follow_up", "negative"];

export interface LogContactOpen {
  leadId: string;
  leadName: string;
  /** Bağlantıdan (WhatsApp, e-posta, arama) ya da plandan gelen kanal: özet satırı olarak görünür. */
  type?: ActivityTypeDto;
  outcome?: ActivityOutcomeDto;
  /** `type` seçili gelir ama kanal seçenekleri açık kalır (liste hücresinden: kullanıcı başka kanala geçebilir). */
  pickChannel?: boolean;
  /** Tamamlama modu (Bugün "Tamamla…", plan satırı). */
  activityId?: string | null;
  /** Hızlı kayıt çubuğundan: kanal ve sonuç seçili gelir, odak ekran görüntüsü kutusuna gider. */
  focus?: "file";
}

/**
 * "İletişim kaydet" (eski adı "Temas kaydet"; Faz 7g, iş emri §5.3): Excel'de dört yere yazılan bilgi tek kayıtta. Varsayılan görünüm dört
 * blok (Sonuç, Not, özet satırı, düğmeler); kanal, zaman, takip ve durum gerektiğinde açılır (Hick). Tek istek.
 */
export function LogContactDialog({
  open,
  onClose,
  onSaved,
}: {
  open: LogContactOpen;
  onClose: () => void;
  /** `completed`: kayıt planlı bir işi tamamladı ("Tamamla…" ile açıldı ve plan seçili kaldı). */
  onSaved: (r: LogContactResultDto, completed: boolean) => void;
}) {
  const { t, lang } = useLang();
  const { toast, isAdmin } = useCrm();
  const { ref, stageName, reasonName } = useReference();
  const errText = useErrorText();
  // Görüşme notuna eklenecek dosyalar; temas kaydedilince o görüşmeye bağlanarak yüklenir.
  const [files, setFiles] = useState<File[]>([]);
  const [form, setForm] = useState<ContactFormDto | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [s, setS] = useState<DialogState | null>(null);
  const [channelOpen, setChannelOpen] = useState(!open.type || !!open.pickChannel);
  const [moreOpen, setMoreOpen] = useState(false);
  const [workOpen, setWorkOpen] = useState(false);
  // Plan dışarıdan verildiyse ya da elle seçildiyse kanal değişimi onu değiştirmez.
  const [planLocked, setPlanLocked] = useState(open.activityId !== undefined);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const helpId = useId();
  const stageHelpId = useId();
  // "Tamamla…" ile açıldı: başlık, düğme ve bildirim işi tamamlamayı söyler (2026-12-21).
  const completeMode = typeof open.activityId === "string";
  const rules = ref?.contactRules;
  const nowMs = useNow(15_000);
  const bodyRef = useRef<HTMLDivElement>(null);
  const fileBtn = useRef<HTMLButtonElement>(null);
  const loaded = !!s;

  useEffect(() => {
    contactApi.form(open.leadId).then(setForm).catch(setLoadError);
  }, [open.leadId]);
  // Pencere iskeletle açılır, odak kapat düğmesinde kalır; form gelince seçili sonuca (hızlı kayıttan gelindiyse
  // ekran görüntüsü kutusuna) geçer (Enter pencereyi kapatmasın).
  useEffect(() => {
    if (!loaded) return;
    if (open.focus === "file") fileBtn.current?.focus();
    else bodyRef.current?.querySelector<HTMLElement>('input[name="cd-outcome"]:checked')?.focus();
  }, [loaded, open.focus]);
  useEffect(() => {
    if (form && rules && !s) {
      const init = initialState(form, rules, {
        ...(open.type ? { type: open.type } : {}),
        ...(open.outcome ? { outcome: open.outcome } : {}),
        ...(open.activityId !== undefined ? { activityId: open.activityId } : {}),
      });
      setS(init);
      if (!open.type && !open.pickChannel && init.activityId) setChannelOpen(false);
    }
  }, [form, rules, s, open]);

  // Yeni kayıtta "Takip edilecek" ve "Olumsuz" seçilmez (2026-12-16): olumsuz cevap "Dönüş alındı · İlgisiz"dir. Eski
  // kayıtlarda bu sonuçlar durur; geçmiş süzgeci ve kayıt düzeltme penceresi tam listeyi kullanır.
  const order = useMemo<ActivityOutcomeDto[]>(
    () => ((ref?.outcomeDisplayOrder ?? []) as ActivityOutcomeDto[]).filter((o) => !HIDDEN_OUTCOMES.includes(o)),
    [ref],
  );
  const requestClose = () => (s && (s.note.trim() || files.length) && !saving ? setConfirmClose(true) : onClose());

  const body = () => {
    if (loadError)
      return (
        <p className="field-err" role="alert">
          {errText(loadError)}
        </p>
      );
    if (!form || !rules || !s || !ref) {
      return (
        <div className="cd-skel" aria-busy="true" aria-label={t("common.loading")}>
          <Skeleton h={20} w={160} />
          <Skeleton h={88} />
          <Skeleton h={72} />
          <Skeleton h={20} w={240} />
        </div>
      );
    }
    const up = (patch: Partial<DialogState>, re = false) =>
      setS((prev) => {
        const next = { ...prev!, ...patch };
        return re ? retarget(next, form, rules) : next;
      });
    const planned = form.openActivities.find((a) => a.id === s.activityId);
    const choice = stageChoice(s, form, rules);
    const target = effectiveTarget(s, form, rules);
    const blocked = nextBlocked(s, form, rules);
    // Yönetici dosya, dönüş sorusu ve Kaybedildi notundan muaf (2026-12-11).
    const blockers = saveBlockers(s, form, rules, nowMs, files.length, isAdmin);
    const evidence = evidenceRule(s.type, form.lead.currentStage, target, isAdmin);
    const statusVisible = showsStatus(form, s, rules);
    const reply = replyChoice(s, form);
    const typeLabel = (x: ActivityTypeDto) => t(`activity.type.${x}`);
    const nextText =
      blocked === "closed"
        ? t("contact.closedNoNext")
        : s.planNext && s.nextDueAt
          ? t("contact.nextSummary", {
              what: `${typeLabel(s.nextType)}, ${new Date(s.nextDueAt).toLocaleString(localeOf(lang), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`,
            })
          : blockers.includes("contact.needNext")
            ? t("contact.noNextRequired")
            : t("contact.noNext");

    return (
      <div className="cd" ref={bodyRef}>
        {/* 1. Tamamlanacak iş */}
        {(planned || form.openActivities.length > 0) && (
          <div className="cd-line">
            <Icon name="check" size={16} />
            <span>
              {planned
                ? t("contact.completes", { subject: planned.subject, due: fmtDate(planned.dueAt) })
                : t("contact.asNew")}
            </span>
            <button type="button" className="link-btn" aria-expanded={workOpen} onClick={() => setWorkOpen((v) => !v)}>
              {t("contact.change")}
            </button>
          </div>
        )}
        {workOpen && (
          <fieldset className="cd-pick">
            <legend className="sr-only">{t("contact.completes", { subject: "", due: "" })}</legend>
            {form.openActivities.map((a) => (
              <label key={a.id} className="cd-opt">
                <input
                  type="radio"
                  name="cd-work"
                  checked={s.activityId === a.id}
                  onChange={() => {
                    setPlanLocked(true);
                    setS(pickPlan(s, a, form, rules, open.outcome));
                  }}
                />
                <Icon name={ACTIVITY_ICON[a.type]} size={16} /> {a.subject} · {fmtDate(a.dueAt, true)}
              </label>
            ))}
            <label className="cd-opt">
              <input
                type="radio"
                name="cd-work"
                checked={s.activityId === null}
                onChange={() => {
                  setPlanLocked(true);
                  up({ activityId: null });
                }}
              />
              {t("contact.asNew")}
            </label>
          </fieldset>
        )}

        {/* 2. Kanal */}
        {channelOpen ? (
          <fieldset className="cd-seg" role="radiogroup">
            <legend className="field-l">{t("contact.channel")}</legend>
            <div className="seg-row">
              {form.channels.map((c) => (
                <label key={c} className={"seg-chip" + (s.type === c ? " on" : "")}>
                  <input
                    type="radio"
                    name="cd-type"
                    value={c}
                    checked={s.type === c}
                    onChange={() => setS(changeChannel(s, c, form, rules, { presetOutcome: open.outcome, planLocked }))}
                  />
                  <Icon name={ACTIVITY_ICON[c]} size={16} />
                  <span>{typeLabel(c)}</span>
                  {(c === "call" || c === "whatsapp") && (
                    <small className="seg-sub">{t(`contact.channelHelp.${c}`)}</small>
                  )}
                </label>
              ))}
            </div>
          </fieldset>
        ) : (
          <div className="cd-line">
            <Icon name={ACTIVITY_ICON[s.type]} size={16} />
            <span>
              {t("contact.channel")}: <b>{typeLabel(s.type)}</b>
            </span>
            <button type="button" className="link-btn" onClick={() => setChannelOpen(true)}>
              {t("contact.change")}
            </button>
          </div>
        )}

        {/* 3. Sonuç */}
        <fieldset className="cd-seg" role="radiogroup" aria-describedby={helpId}>
          <legend className="field-l">{t("contact.outcome")}</legend>
          <div className="seg-row">
            {order.flatMap((o) =>
              // "Dönüş alındı" iki seçenektir (2026-12-16): İlgili → Üzerinde çalışılıyor, İlgisiz → Kaybedildi.
              o === "reply_received"
                ? REPLY_CHOICES.map((c) => (
                    <label key={`${o}-${c}`} className={"seg-chip" + (reply === c ? " on" : "")}>
                      <input
                        type="radio"
                        name="cd-outcome"
                        value={`${o}-${c}`}
                        checked={reply === c}
                        onChange={() => setS(pickReply(s, c, form, rules))}
                      />
                      <span>{t(c === "interested" ? "contact.reply.interested" : "contact.reply.notInterested")}</span>
                    </label>
                  ))
                : [
                    <label key={o} className={"seg-chip" + (s.outcome === o ? " on" : "")}>
                      <input
                        type="radio"
                        name="cd-outcome"
                        value={o}
                        checked={s.outcome === o}
                        onChange={() => setS(pickOutcome(s, o, form, rules))}
                      />
                      <span>{t(`activity.outcome.${o}`)}</span>
                    </label>,
                  ],
            )}
          </div>
          <p className="field-h" id={helpId}>
            {t(reply === "not_interested" ? "contact.help.reply_not_interested" : `contact.help.${s.outcome}`)}
          </p>
          {showsReplied(s.outcome, rules) && (
            <label className="cd-check">
              <input type="checkbox" checked={s.replied} onChange={(e) => up({ replied: e.target.checked })} />
              {t("contact.replied")}
            </label>
          )}
        </fieldset>

        {/* 7. Aşama: panodaki sütunlar; sonuç önerir, kullanıcı seçer (2026-12-21). */}
        {choice.options.length > 1 && (
          <fieldset className="cd-seg cd-stage" role="radiogroup" aria-describedby={stageHelpId}>
            <legend className="field-l">{t("contact.stage.label")}</legend>
            <div className="seg-row">
              {choice.options.map((o) => (
                <label
                  key={o.code}
                  className={"seg-chip" + (choice.selected === o.code ? " on" : "") + (o.disabled ? " off" : "")}
                >
                  <input
                    type="radio"
                    name="cd-stage"
                    value={o.code}
                    checked={choice.selected === o.code}
                    disabled={o.disabled}
                    onChange={() => up({ stage: o.code })}
                  />
                  <span>{stageName(o.code)}</span>
                  {o.current && <small className="seg-sub">{t("contact.stage.current")}</small>}
                </label>
              ))}
            </div>
            <p className="field-h" id={stageHelpId}>
              {choice.locked
                ? t("contact.stage.locked", { stage: stageName(choice.selected) })
                : target === null
                  ? t("contact.stage.keep", { stage: stageName(choice.selected) })
                  : choice.floor === target
                    ? t("contact.stage.floor", { stage: stageName(target) })
                    : t("contact.stage.move", { stage: stageName(target) })}
            </p>
            {(target === "PROPOSAL" || target === "WON") && (
              <div className="cd-next">
                <label
                  className={
                    "field" +
                    (blockers.includes("contact.needAmount") || blockers.includes("contact.badAmount")
                      ? " has-error"
                      : "")
                  }
                >
                  <span className="field-l">
                    {target === "WON" ? t("dialog.won.amount") : t("contact.proposalAmount")}
                  </span>
                  <input
                    inputMode="decimal"
                    value={s.amount}
                    onChange={(e) => up({ amount: e.target.value })}
                    aria-required={target === "WON"}
                  />
                </label>
                <label className="field">
                  <span className="field-l">{t("dialog.won.currency")}</span>
                  <select value={s.currency} onChange={(e) => up({ currency: e.target.value })}>
                    {ref.currencies.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {target === "LOST" && (
              <label className={"field" + (blockers.includes("contact.needReason") ? " has-error" : "")}>
                <span className="field-l">{t("dialog.lost.reason")}</span>
                <select value={s.lostReason} onChange={(e) => up({ lostReason: e.target.value })} aria-required="true">
                  <option value="">—</option>
                  {ref.lostReasons.map((r) => (
                    <option key={r.code} value={r.code}>
                      {reasonName(r.code)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {target === "LOST" && (
              <label className={"field" + (blockers.includes("contact.needLostNote") ? " has-error" : "")}>
                <span className="field-l">{t("dialog.lost.note")}</span>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={s.lostNote}
                  aria-required={!isAdmin}
                  placeholder={t("dialog.lost.notePh")}
                  onChange={(e) => up({ lostNote: e.target.value })}
                />
              </label>
            )}
          </fieldset>
        )}

        {/* 4. Not */}
        <label className="field">
          <span className="field-l">{t("contact.note")}</span>
          <textarea
            rows={3}
            maxLength={rules.noteMax}
            value={s.note}
            placeholder={t("contact.notePlaceholder")}
            onChange={(e) => up({ note: e.target.value })}
          />
          {s.note.length > 3500 && (
            <span className="field-h">
              {s.note.length} / {rules.noteMax}
            </span>
          )}
        </label>
        <FilePicker
          files={files}
          onChange={setFiles}
          rules={ref.attachments}
          disabled={saving}
          boxed
          required={evidence.required}
          purpose={t(evidence.purposeKey)}
          buttonRef={fileBtn}
        />

        {/* 5. Zaman ve takip özeti */}
        <div className="cd-line">
          <Icon name="clock" size={16} />
          <span>{nextText}</span>
          {!blocked && (
            <button type="button" className="link-btn" aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}>
              {t("contact.change")}
            </button>
          )}
        </div>
        {/* Görüşme zamanı sorulmaz, kayıt anı yazılır (2026-12-16); burada yalnız sonraki takip planlanır. */}
        {(moreOpen || blockers.includes("contact.needNext")) && (
          <div className="cd-more">
            {!blocked && (
              <>
                <label className="cd-check">
                  <input
                    type="checkbox"
                    checked={s.planNext}
                    aria-invalid={blockers.includes("contact.needNext") || undefined}
                    onChange={(e) => up({ planNext: e.target.checked })}
                  />
                  {t("contact.planNext")}
                </label>
                {s.planNext && (
                  <div className="cd-next">
                    <label className="field">
                      <span className="field-l">{t("activity.type")}</span>
                      <select value={s.nextType} onChange={(e) => up({ nextType: e.target.value as ActivityTypeDto })}>
                        {ref.contactChannels.map((c) => (
                          <option key={c} value={c}>
                            {typeLabel(c)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span className="field-l">{t("activity.due")}</span>
                      <input
                        type="datetime-local"
                        value={s.nextDueAt ? toLocalInput(s.nextDueAt) : ""}
                        onChange={(e) =>
                          up({ nextDueAt: e.target.value ? new Date(e.target.value).toISOString() : "" })
                        }
                      />
                    </label>
                    <div className="cd-park" role="group" aria-label={t("contact.park")}>
                      <span className="field-l">{t("contact.park")}</span>
                      {[30, 60].map((d) => (
                        <Button key={d} size="sm" onClick={() => up({ nextDueAt: parkedDue(d) })}>
                          {t("contact.parkDays", { n: d })}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* 6. Müşteri durumu */}
        {statusVisible && (
          <label className="field">
            <span className="field-l">{t("customerStatus.label")}</span>
            <select
              value={s.status === undefined ? (form.lead.customerStatus ?? "") : (s.status ?? "")}
              onChange={(e) => setS(setStatus(s, e.target.value || null, rules))}
            >
              <option value="">{t("customerStatus.none")}</option>
              {ref.customerStatuses.map((x) => (
                <option key={x.code} value={x.code}>
                  {t(`customerStatus.${x.code}`)}
                </option>
              ))}
            </select>
            <span className="field-h">{t("customerStatus.help")}</span>
          </label>
        )}

        {/* 8. Havuz bilgisi */}
        {form.assignsOnSave && (
          <p className="cd-line cd-info">
            <Icon name="hand" size={16} />
            <span>{t("contact.assignsOnSave")}</span>
          </p>
        )}
        {blockers.length > 0 && <p className="field-h cd-block">{blockers.map((b) => t(b)).join(" · ")}</p>}
        {saveError && (
          <p className="field-err" role="alert">
            <Icon name="warn" size={14} /> {saveError}
          </p>
        )}
        {confirmClose && (
          <div className="cd-confirm" role="alertdialog" aria-label={t("contact.discardTitle")}>
            <p>{t("contact.discardTitle")}</p>
            <Button variant="pri" autoFocus onClick={() => setConfirmClose(false)}>
              {t("contact.keepEditing")}
            </Button>
            <Button onClick={onClose}>{t("common.close")}</Button>
          </div>
        )}
      </div>
    );
  };

  const save = async () => {
    if (!form || !rules || !s) return;
    if (saveBlockers(s, form, rules, nowMs, files.length, isAdmin).length) return;
    setSaving(true);
    setSaveError(null);
    try {
      const r = await contactApi.log(open.leadId, buildBody(s, form, rules));
      if (files.length) {
        const failed = await uploadAll(open.leadId, files, r.activity.id);
        if (failed.length) toast(t("attach.failedSaved", { names: failed.join(", ") }), { bad: true });
      }
      onSaved(r, completeMode && s.activityId !== null);
    } catch (e) {
      const text = errText(e);
      setSaveError(text === "network" ? t("contact.netError") : text);
    } finally {
      setSaving(false);
    }
  };
  const ready = !!(form && rules && s);
  const blocked = ready && saveBlockers(s!, form!, rules!, nowMs, files.length, isAdmin).length > 0;
  // Ana düğme ne olacağını söyler: "Tamamla ve taşı: Kaybedildi".
  const completing = completeMode && (!s || s.activityId !== null);
  const moveTo = ready ? effectiveTarget(s!, form!, rules!) : null;
  const saveLabel = moveTo
    ? t(completing ? "contact.btn.completeMove" : "contact.btn.saveMove", { stage: stageName(moveTo) })
    : completing
      ? t("contact.btn.complete")
      : t("common.save");

  return (
    <Modal
      title={t(completing ? "contact.completeTitle" : "contact.log")}
      onClose={requestClose}
      width={560}
      footer={
        <>
          <Button onClick={requestClose}>{t("common.cancel")}</Button>
          <Button variant="pri" size="lg" loading={saving} disabled={!ready || blocked} onClick={save}>
            {saving ? t("contact.saving") : saveLabel}
          </Button>
        </>
      }
    >
      <p className="cd-sub">
        {open.leadName}
        {form ? ` · ${stageName(form.lead.currentStage)}` : ""}
      </p>
      {body()}
    </Modal>
  );
}
