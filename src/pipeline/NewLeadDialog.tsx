import { useEffect, useRef, useState } from "react";
import { Button, Field, Modal, fmtDate } from "../components/ui";
import { countryOptions } from "../domain/constants";
import { useLang } from "../i18n";
import { navigate } from "../router";
import { useCrm } from "../state/CrmContext";
import { PipelineError, pipelineApi } from "./api";
import type {
  ActivityTypeDto,
  CourtCountBandDto,
  CustomerProfileDto,
  CustomerStatusDto,
  InstallSiteDto,
  InstallTimelineDto,
  LeadDuplicateDetailsDto,
  ProductPrefsDto,
} from "../modules/sales-pipeline/api/dto";
import { uploadAll } from "./attachments/attachmentApi";
import { FilePicker } from "./attachments/FilePicker";
import { contactApi } from "./contact/contactApi";
import { ProductPrefsForm } from "./contact/LeadSections";
import { evidenceRule, statusStage } from "./contact/dialogState";
import { StageContactFields } from "./StageDialogs";
import { useErrorText, useReference, useTeamNames } from "./hooks";

/** Sunucunun mükerrer lead cevabı: açık lead (ret) ya da yalnız kapanmış lead (onayla açılır). */
type Duplicate = { closed: boolean; d: LeadDuplicateDetailsDto };

/**
 * Manuel lead ekleme formu. Doğrulama sunucuda; alan hataları koddan alana eşlenir. Aynı e-posta ya da telefonla
 * lead varsa yeni lead açılmaz: form mevcut lead'e götürür (kapanmış lead'de "Yine de yeni lead aç" onayı).
 */
export function NewLeadDialog({ onClose }: { onClose: () => void }) {
  const { t, lang } = useLang();
  const { toast, isAdmin } = useCrm();
  const { team, nameOf } = useTeamNames();
  const errText = useErrorText();
  const [f, setF] = useState({
    fullName: "",
    email: "",
    phone: "",
    country: "",
    city: "",
    company: "",
    productInterest: "",
    expectedCloseDate: "",
    notes: "",
    customerStatus: "",
    installSite: "",
    installTimeline: "",
    customerProfile: "",
    courtCountBand: "",
    // Faz 7g (§5.7): varsayılan "Otomatik (ülke kuralına göre)" → sorumlu gönderilmez.
    assignedUserId: "auto",
    isTest: false,
  });
  const [products, setProducts] = useState<ProductPrefsDto>([]);
  const { ref, stageName, reasonName } = useReference();
  const [dup, setDup] = useState<Duplicate | null>(null);
  // Uyarı formun altında: görünür olsun (uzun formda kaydırılmış kalabilir).
  const dupRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (dup) dupRef.current?.scrollIntoView({ block: "nearest" });
  }, [dup]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ field: string; text: string } | null>(null);
  // Olumlu durumla açılan lead doğrudan Üzerinde çalışılıyor'da açılır (2026-12-01); temas kanal ve zamanla yazılır.
  const [touch, setTouch] = useState<{ type: ActivityTypeDto; at: string | null }>({ type: "call", at: null });
  const stageTarget = ref ? statusStage(ref.contactRules, f.customerStatus || null, "NEW") : null;
  // "İlgisiz" lead'i Kaybedildi açar (2026-12-03): neden (önseçili) ve not zorunlu. Dosya ilk iletişim kuralıyla istenir.
  const isLost = stageTarget === "LOST";
  const [lost, setLost] = useState({ reason: "", note: "" });
  const lostReason = lost.reason || (ref?.contactRules.statusLostReasons[f.customerStatus] ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [fileTried, setFileTried] = useState(false);
  const fileBtn = useRef<HTMLButtonElement>(null);
  // Yönetici dosya ve Kaybedildi notundan muaf (2026-12-11); neden herkese zorunlu.
  const evidence = evidenceRule(isLost ? null : touch.type, "NEW", stageTarget, isAdmin);
  const set =
    (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      // Kimlik değişince eski mükerrer uyarısı geçersiz (test kutusu da eşleşmeyi değiştirir).
      if (k === "email" || k === "phone" || k === "isTest") setDup(null);
      setF((s) => ({
        ...s,
        [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value,
      }));
    };
  const fieldErr = (k: string) => (err?.field === k ? err.text : "");

  const openExisting = (leadId: string) => {
    onClose();
    navigate("lead", undefined, leadId);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void send(false);
  };

  const send = async (confirmAfterClosed: boolean) => {
    setErr(null);
    setDup(null);
    if (!f.fullName.trim()) return setErr({ field: "fullName", text: t("err.lead.name_required") });
    if (!f.email.trim() && !f.phone.trim()) return setErr({ field: "email", text: t("new.contactErr") });
    if (isLost && !lostReason) return setErr({ field: "lostReason", text: t("dialog.lost.reasonErr") });
    if (isLost && !isAdmin && !lost.note.trim()) return setErr({ field: "lostNote", text: t("dialog.lost.noteErr") });
    setFileTried(true);
    if (evidence.required && !files.length) return fileBtn.current?.focus();
    setBusy(true);
    try {
      const r = await pipelineApi.create({
        fullName: f.fullName,
        email: f.email,
        phone: f.phone,
        country: f.country,
        city: f.city,
        company: f.company,
        productInterest: f.productInterest,
        notes: f.notes,
        isTest: f.isTest,
        ...(confirmAfterClosed ? { confirmAfterClosed: true } : {}),
        // "İlgisiz" açılışta yazılmaz: lead açıldıktan sonra nedeni ve notuyla birlikte yazılır.
        ...(f.customerStatus && !isLost ? { customerStatus: f.customerStatus as CustomerStatusDto } : {}),
        // Fırsat alanları, ürünler, form cevapları ve sorumlu yalnız yöneticide (sunucu kuralıyla aynı).
        ...(isAdmin
          ? {
              expectedCloseDate: f.expectedCloseDate || null,
              products,
              installSite: (f.installSite || null) as InstallSiteDto | null,
              installTimeline: (f.installTimeline || null) as InstallTimelineDto | null,
              customerProfile: (f.customerProfile || null) as CustomerProfileDto | null,
              courtCountBand: (f.courtCountBand || null) as CourtCountBandDto | null,
              ...(f.assignedUserId === "auto" ? {} : { assignedUserId: f.assignedUserId || null }),
            }
          : {}),
      });
      toast(r.personMatched ? `${t("new.created")} · ${t("new.personMatched")}` : t("new.created"));
      if (stageTarget) {
        try {
          if (isLost) {
            await contactApi.setStatus(r.lead.id, f.customerStatus, {
              applyStage: true,
              lost: { reasonCode: lostReason, note: lost.note.trim() },
            });
          } else {
            await pipelineApi.changeStage(r.lead.id, {
              target: stageTarget,
              contact: { type: touch.type, occurredAt: touch.at ? new Date(touch.at).toISOString() : null },
            });
          }
          if (files.length) {
            const failed = await uploadAll(r.lead.id, files);
            if (failed.length) toast(t("attach.failedSaved", { names: failed.join(", ") }), { bad: true });
          }
          toast(t("stage.changed", { stage: stageName(stageTarget) }));
        } catch (ex) {
          // Lead açıldı; aşama taşınamadıysa nedeni söylenir, lead Yeni lead'de kalır.
          toast(errText(ex), { bad: true });
        }
      }
      onClose();
      navigate("lead", undefined, r.lead.id);
    } catch (ex) {
      if (ex instanceof PipelineError && (ex.code === "lead.duplicate" || ex.code === "lead.duplicate_closed")) {
        setDup({ closed: ex.code === "lead.duplicate_closed", d: ex.details as unknown as LeadDuplicateDetailsDto });
        return;
      }
      const field =
        ex instanceof PipelineError
          ? ex.code.startsWith("email")
            ? "email"
            : ex.code.startsWith("phone")
              ? "phone"
              : ex.code.includes("country")
                ? "country"
                : ex.code.includes("name")
                  ? "fullName"
                  : ex.code.includes("court_count")
                    ? "courtCount"
                    : ex.code.includes("expected_close")
                      ? "expectedCloseDate"
                      : ""
          : "";
      if (field) setErr({ field, text: errText(ex) });
      else toast(errText(ex), { bad: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={t("new.title")} onClose={onClose} width={560}>
      <form onSubmit={submit} noValidate className="new-lead">
        <Field label={t("new.fullName")} error={fieldErr("fullName")}>
          <input value={f.fullName} onChange={set("fullName")} autoComplete="off" required />
        </Field>
        <div className="form-2">
          <Field label={t("new.email")} error={fieldErr("email")}>
            <input type="email" inputMode="email" value={f.email} onChange={set("email")} />
          </Field>
          <Field label={t("new.phone")} hint={t("new.phoneHint")} error={fieldErr("phone")}>
            <input type="tel" inputMode="tel" value={f.phone} onChange={set("phone")} />
          </Field>
        </div>
        <div className="form-2">
          <Field label={t("new.country")} error={fieldErr("country")}>
            <select value={f.country} onChange={set("country")}>
              <option value="">—</option>
              {countryOptions(lang).map(([code, name]) => (
                <option key={code} value={code}>
                  {name} ({code})
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("new.city")}>
            <input value={f.city} onChange={set("city")} />
          </Field>
        </div>
        <div className="form-2">
          <Field label={t("new.company")}>
            <input value={f.company} onChange={set("company")} />
          </Field>
          <Field label={t("new.product")}>
            <input value={f.productInterest} onChange={set("productInterest")} maxLength={200} />
          </Field>
        </div>
        <Field label={t("new.notes")}>
          <textarea rows={2} value={f.notes} onChange={set("notes")} />
        </Field>
        <Field label={t("customerStatus.label")} hint={t("customerStatus.help")}>
          <select value={f.customerStatus} onChange={set("customerStatus")}>
            <option value="">{t("customerStatus.none")}</option>
            {(ref?.customerStatuses ?? []).map((x) => (
              <option key={x.code} value={x.code}>
                {t(`customerStatus.${x.code}`)}
              </option>
            ))}
          </select>
        </Field>
        {stageTarget && ref && (
          <>
            <p className="field-h">{t("contact.stageFixed", { stage: stageName(stageTarget) })}</p>
            {isLost ? (
              <>
                <Field label={t("dialog.lost.reason")} error={fieldErr("lostReason")}>
                  <select
                    value={lostReason}
                    aria-required="true"
                    onChange={(e) => setLost((x) => ({ ...x, reason: e.target.value }))}
                  >
                    {ref.lostReasons.map((x) => (
                      <option key={x.code} value={x.code}>
                        {reasonName(x.code)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t("dialog.lost.note")} error={fieldErr("lostNote")}>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={lost.note}
                    aria-required={!isAdmin}
                    placeholder={t("dialog.lost.notePh")}
                    onChange={(e) => setLost((x) => ({ ...x, note: e.target.value }))}
                  />
                </Field>
              </>
            ) : (
              <StageContactFields channels={ref.contactChannels} value={touch} disabled={busy} onChange={setTouch} />
            )}
            <FilePicker
              files={files}
              onChange={setFiles}
              rules={ref.attachments}
              disabled={busy}
              boxed
              required={evidence.required}
              purpose={t(evidence.purposeKey)}
              showError={fileTried}
              buttonRef={fileBtn}
            />
          </>
        )}
        {isAdmin && (
          <details className="new-more">
            <summary>{t("new.more")}</summary>
            <div className="field">
              <span className="field-l">{t("product.title")}</span>
              <ProductPrefsForm value={products} onChange={setProducts} />
            </div>
            <div className="form-2">
              {(
                [
                  ["installSite", "answer.installSite", "answer.site", ref?.installSites ?? []],
                  [
                    "installTimeline",
                    "answer.installTimeline",
                    "answer.timeline",
                    (ref?.installTimelines ?? []).map((x) => x.code),
                  ],
                  ["customerProfile", "answer.customerProfile", "answer.profile", ref?.customerProfiles ?? []],
                  ["courtCountBand", "answer.courtCountBand", "answer.band", ref?.courtCountBands ?? []],
                ] as const
              ).map(([key, label, prefix, codes]) => (
                <Field key={key} label={t(label)}>
                  <select value={f[key]} onChange={set(key)}>
                    <option value="">—</option>
                    {codes.map((c) => (
                      <option key={c} value={c}>
                        {t(`${prefix}.${c}`)}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
            </div>
            <Field label={t("lead.expectedClose")} error={fieldErr("expectedCloseDate")}>
              <input type="date" value={f.expectedCloseDate} onChange={set("expectedCloseDate")} />
            </Field>
          </details>
        )}
        {isAdmin && (
          <Field label={t("new.assign")}>
            <select value={f.assignedUserId} onChange={set("assignedUserId")}>
              <option value="auto">{t("new.assignAuto")}</option>
              <option value="">{t("common.pool")}</option>
              {team.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {isAdmin && (
          <label className="check">
            <input type="checkbox" checked={f.isTest} onChange={set("isTest")} /> {t("new.isTest")}
          </label>
        )}
        {dup && (
          <div className="dup-notice" role="alert" ref={dupRef}>
            <p>
              {t(dup.closed ? "new.dup.closed" : "new.dup.open", {
                stage: stageName(dup.d.stage),
                date: fmtDate(dup.d.createdAt),
                owner: nameOf(dup.d.assignedUserId),
              })}
            </p>
            {!dup.d.canOpen && <p className="muted">{t("new.dup.askAdmin")}</p>}
            <div className="dup-actions">
              {dup.d.canOpen && (
                <Button icon="arrow" onClick={() => openExisting(dup.d.leadId)}>
                  {t("new.dup.openExisting")}
                </Button>
              )}
              {dup.closed && (
                <Button loading={busy} onClick={() => void send(true)}>
                  {t("new.dup.createAnyway")}
                </Button>
              )}
            </div>
          </div>
        )}
        <div className="modal-actions">
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="pri" type="submit" loading={busy} icon="plus">
            {t("new.create")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
