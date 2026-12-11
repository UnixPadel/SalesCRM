import { useCallback, useRef, useState, type ReactNode } from "react";
import { Button, Modal } from "../../components/ui";
import { refName, useLang } from "../../i18n";
import type { ActivityTypeDto, LeadDto, LeadListDto, ReferenceDto } from "../../modules/sales-pipeline/api/dto";
import type { CustomerStatusBody } from "../../modules/sales-pipeline/api/dto.contact";
import { useCrm } from "../../state/CrmContext";
import { PipelineError, pipelineApi } from "../api";
import { uploadAll } from "../attachments/attachmentApi";
import { FilePicker } from "../attachments/FilePicker";
import { useErrorText } from "../hooks";
import { LostDialog, StageContactFields } from "../StageDialogs";
import { contactApi } from "./contactApi";
import { evidenceRule, statusStage } from "./dialogState";

type StatusLead = Pick<LeadDto, "id" | "currentStage" | "customerStatus"> & {
  contact?: Pick<LeadListDto["contact"], "count">;
};

/**
 * Müşteri durumu → pano (2026-12-01, ADR-0017): lead sayfası ve liste hücresi durumu bu akışla değiştirir. Olumlu durum
 * lead'i Üzerinde çalışılıyor'a taşır (sunucu kuralı, `applyStage`); lead'in temas kaydı yoksa önce kanal ve zaman
 * sorulur (aşama kapısı). "İlgisiz" (2026-12-03) lead'i Kaybedildi yapar: önce Kaybedildi penceresi açılır, neden ve not
 * girilmeden hiçbir şey kaydedilmez. Kayıttan sonra "Geri al" hem aşamayı hem durumu geri çevirir.
 */
export function useStatusChange(ref: ReferenceDto | null, onSaved: (lead: LeadDto) => void) {
  const { t, lang } = useLang();
  const { toast, isAdmin } = useCrm();
  const errText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<{ lead: StatusLead; status: string | null } | null>(null);
  const [contact, setContact] = useState<{ type: ActivityTypeDto; at: string | null }>({ type: "call", at: null });
  const [files, setFiles] = useState<File[]>([]);
  const [fileTried, setFileTried] = useState(false);
  const fileBtn = useRef<HTMLButtonElement>(null);

  const stageName = useCallback(
    (code: string) => {
      const s = ref?.stages.find((x) => x.code === code);
      return s ? refName(lang, "stage", s) : code;
    },
    [ref, lang],
  );

  const openAsk = useCallback((lead: StatusLead, status: string | null) => {
    setContact({ type: "call", at: null });
    setFiles([]);
    setFileTried(false);
    setAsk({ lead, status });
  }, []);

  const save = useCallback(
    async (
      lead: StatusLead,
      status: string | null,
      extra: Pick<CustomerStatusBody, "contact" | "lost"> = {},
      attach: readonly File[] = [],
    ) => {
      setBusy(true);
      try {
        const r = await contactApi.setStatus(lead.id, status, { applyStage: true, ...extra });
        if (attach.length) {
          const failed = await uploadAll(lead.id, attach);
          if (failed.length) toast(t("attach.failedSaved", { names: failed.join(", ") }), { bad: true });
        }
        setAsk(null);
        const before = lead.customerStatus;
        if (r.stageChange) {
          toast(t("customerStatus.stageMoved", { stage: stageName(r.stageChange.to) }), {
            action: {
              label: t("stage.undo"),
              run: () =>
                pipelineApi
                  .undo(lead.id)
                  .then(() => contactApi.setStatus(lead.id, before, { applyStage: false }))
                  .then((l) => {
                    toast(t("stage.undone"));
                    onSaved(l);
                  })
                  .catch((e) => toast(errText(e), { bad: true })),
            },
          });
        } else toast(t("customerStatus.saved"));
        onSaved(r);
        return true;
      } catch (e) {
        // Satır eskimiş olabilir: sunucu temas istiyorsa pencere kanal ve tarih alanlarıyla açılır.
        if (e instanceof PipelineError && e.code === "stage.contact_required" && !extra.contact) openAsk(lead, status);
        toast(errText(e), { bad: true });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [t, toast, errText, onSaved, openAsk, stageName],
  );

  const change = useCallback(
    (lead: StatusLead, status: string | null) => {
      if ((lead.customerStatus ?? null) === status) return;
      const target = ref ? statusStage(ref.contactRules, status, lead.currentStage) : null;
      // Liste ve detay temas özetini taşır; taşımayan çağrıda kararı sunucu verir (`stage.contact_required`).
      // Yönetici aşama kapısından muaftır (2026-12-11).
      if (target === "LOST" || (target && !isAdmin && lead.contact?.count === 0)) {
        openAsk(lead, status);
        return;
      }
      void save(lead, status);
    },
    [ref, save, openAsk, isAdmin],
  );

  let dialog: ReactNode = null;
  if (ask && ref) {
    const target = statusStage(ref.contactRules, ask.status, ask.lead.currentStage);
    const lost = target === "LOST";
    const evidence = evidenceRule(lost ? null : contact.type, ask.lead.currentStage, target, isAdmin);
    const picker = (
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
    );
    dialog = lost ? (
      <LostDialog
        reasons={ref.lostReasons}
        initialReason={ask.status ? ref.contactRules.statusLostReasons[ask.status] : undefined}
        noteOptional={isAdmin}
        saving={busy}
        extra={picker}
        onCancel={() => setAsk(null)}
        onConfirm={(b) =>
          void save(
            ask.lead,
            ask.status,
            { lost: { reasonCode: b.lostReasonCode ?? "", note: b.lostNote ?? "" } },
            files,
          )
        }
      />
    ) : (
      <Modal title={target ? stageName(target) : t("customerStatus.label")} onClose={() => setAsk(null)} width={440}>
        <p className="lede">
          {t("customerStatus.label")}: <b>{ask.status ? t(`customerStatus.${ask.status}`) : "—"}</b>
          {target && <> · {t("contact.stageFixed", { stage: stageName(target) })}</>}
        </p>
        <StageContactFields channels={ref.contactChannels} value={contact} disabled={busy} onChange={setContact} />
        {picker}
        <div className="modal-actions">
          <Button onClick={() => setAsk(null)}>{t("common.cancel")}</Button>
          <Button
            variant="pri"
            loading={busy}
            onClick={() => {
              setFileTried(true);
              if (evidence.required && !files.length) {
                fileBtn.current?.focus();
                return;
              }
              const occurredAt = contact.at ? new Date(contact.at).toISOString() : null;
              void save(ask.lead, ask.status, { contact: { type: contact.type, occurredAt } }, files);
            }}
          >
            {t("customerStatus.saveMove")}
          </Button>
        </div>
      </Modal>
    );
  }

  return { change, dialog, busy };
}
