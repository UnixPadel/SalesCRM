import { useCallback, useState, type ReactNode } from "react";
import { Button, Modal } from "../../components/ui";
import { refName, useLang } from "../../i18n";
import type { ActivityTypeDto, LeadDto, LeadListDto, ReferenceDto } from "../../modules/sales-pipeline/api/dto";
import { useCrm } from "../../state/CrmContext";
import { PipelineError, pipelineApi } from "../api";
import { useErrorText } from "../hooks";
import { StageContactFields } from "../StageDialogs";
import { contactApi } from "./contactApi";
import { isTerminalStage, statusStage } from "./dialogState";

type StatusLead = Pick<LeadDto, "id" | "currentStage" | "customerStatus"> & {
  contact?: Pick<LeadListDto["contact"], "count">;
};

/**
 * Müşteri durumu → pano (2026-12-01, ADR-0017): lead sayfası ve liste hücresi durumu bu akışla değiştirir. Olumlu durum
 * lead'i Üzerinde çalışılıyor'a taşır (sunucu kuralı, `applyStage`); lead'in temas kaydı yoksa önce kanal ve zaman
 * sorulur (aşama kapısı). Kayıttan sonra "Geri al" hem aşamayı hem durumu geri çevirir. "İlgisiz" otomatik kayıp
 * yapmaz: `onLost` Kaybedildi penceresini açar (neden ve açıklama zorunlu), kapatılırsa durum yine kayıtlı kalır.
 */
export function useStatusChange(
  ref: ReferenceDto | null,
  onSaved: (lead: LeadDto) => void,
  onLost?: (lead: LeadDto) => void,
) {
  const { t, lang } = useLang();
  const { toast } = useCrm();
  const errText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<{ lead: StatusLead; status: string | null } | null>(null);
  const [contact, setContact] = useState<{ type: ActivityTypeDto; at: string | null }>({ type: "call", at: null });

  const stageName = useCallback(
    (code: string) => {
      const s = ref?.stages.find((x) => x.code === code);
      return s ? refName(lang, "stage", s) : code;
    },
    [ref, lang],
  );

  const save = useCallback(
    async (
      lead: StatusLead,
      status: string | null,
      withContact: { type: ActivityTypeDto; at: string | null } | null,
    ) => {
      setBusy(true);
      try {
        const r = await contactApi.setStatus(lead.id, status, {
          applyStage: true,
          contact: withContact
            ? { type: withContact.type, occurredAt: withContact.at ? new Date(withContact.at).toISOString() : null }
            : null,
        });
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
        if (status === "not_interested" && !isTerminalStage(r.currentStage)) onLost?.(r);
        return true;
      } catch (e) {
        // Satır eskimiş olabilir: sunucu temas istiyorsa pencere kanal ve tarih alanlarıyla açılır.
        if (e instanceof PipelineError && e.code === "stage.contact_required" && !withContact) {
          setContact({ type: "call", at: null });
          setAsk({ lead, status });
        }
        toast(errText(e), { bad: true });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [t, toast, errText, onSaved, onLost, stageName],
  );

  const change = useCallback(
    (lead: StatusLead, status: string | null) => {
      if ((lead.customerStatus ?? null) === status) return;
      const target = ref ? statusStage(ref.contactRules, status, lead.currentStage) : null;
      // Liste ve detay temas özetini taşır; taşımayan çağrıda kararı sunucu verir (`stage.contact_required`).
      if (target && lead.contact?.count === 0) {
        setContact({ type: "call", at: null });
        setAsk({ lead, status });
        return;
      }
      void save(lead, status, null);
    },
    [ref, save],
  );

  let dialog: ReactNode = null;
  if (ask && ref) {
    const target = statusStage(ref.contactRules, ask.status, ask.lead.currentStage);
    dialog = (
      <Modal title={target ? stageName(target) : t("customerStatus.label")} onClose={() => setAsk(null)} width={440}>
        <p className="lede">
          {t("customerStatus.label")}: <b>{ask.status ? t(`customerStatus.${ask.status}`) : "—"}</b>
          {target && <> · {t("contact.stageFixed", { stage: stageName(target) })}</>}
        </p>
        <StageContactFields channels={ref.contactChannels} value={contact} disabled={busy} onChange={setContact} />
        <div className="modal-actions">
          <Button onClick={() => setAsk(null)}>{t("common.cancel")}</Button>
          <Button variant="pri" loading={busy} onClick={() => void save(ask.lead, ask.status, contact)}>
            {t("customerStatus.saveMove")}
          </Button>
        </div>
      </Modal>
    );
  }

  return { change, dialog, busy };
}
