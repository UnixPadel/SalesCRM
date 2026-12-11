import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Modal } from "../components/ui";
import { refName, useLang } from "../i18n";
import type {
  ActivityTypeDto,
  ChangeStageBody,
  LeadDto,
  LeadListDto,
  ReferenceDto,
  StageCodeDto,
} from "../modules/sales-pipeline/api/dto";
import type { StProformaOrderDto } from "../modules/sales-pipeline/api/dto.stProforma";
import { useCrm } from "../state/CrmContext";
import { displayCurrency } from "../state/currency";
import { PipelineError, pipelineApi } from "./api";
import { uploadAll } from "./attachments/attachmentApi";
import { FilePicker } from "./attachments/FilePicker";
import { contactApi } from "./contact/contactApi";
import { evidenceRule } from "./contact/dialogState";
import { useErrorText } from "./hooks";
import {
  ContactedDialog,
  LostDialog,
  ProposalDialog,
  QualifiedDialog,
  StageContactFields,
  WonDialog,
  type MoneyValue,
} from "./StageDialogs";
import { StProformaSection } from "./StProformaSection";

export interface StageMoveOptions {
  /** Kazanıldı penceresini dolduracak son teklif tutarı (detay sayfası zaman çizelgesinden). */
  lastValue?: (lead: LeadDto) => MoneyValue | null;
}

/**
 * Tek giriş noktası: detay sayfası, Kanban sürükle-bırak ve "Sonraki aşama" düğmesi aynı akışı çağırır.
 * Kural (ileri / ek bilgi) sunucuda; arayüz yalnız gereken pencereyi açar ve sonucu gösterir.
 * En fazla iki tık: 1) hedef aşama, 2) varsa pencere onayı.
 */
export function useStageMove(
  ref: ReferenceDto | null,
  onChanged: (lead: LeadDto) => void,
  opts: StageMoveOptions = {},
) {
  const { t, lang } = useLang();
  const { toast, isAdmin } = useCrm();
  const errText = useErrorText();
  // `needContact`: lead'in temas kaydı yok ve hedef aşama temas gerektiriyor (aşama kapısı); pencere kanal ve tarih sorar.
  const [pending, setPending] = useState<{ lead: LeadDto; target: StageCodeDto; needContact: boolean } | null>(null);
  const [contact, setContact] = useState<{ type: ActivityTypeDto; at: string | null }>({ type: "call", at: null });
  const [saving, setSaving] = useState(false);
  // Aşama penceresinde seçilen dosyalar; aşama değişince lead'e yüklenir (2026-11-19). Dosya yalnız ilk iletişimde
  // zorunludur (`evidenceRule`, 2026-12-03): Yeni lead'den çıkarken kanal soruluyorsa ve kanal WhatsApp ya da telefonsa.
  const [files, setFiles] = useState<File[]>([]);
  const [fileTried, setFileTried] = useState(false);
  const fileBtn = useRef<HTMLButtonElement>(null);
  // UnixPadelST proforma işareti (2026-12-10): Sıcak lead penceresi açılınca bu müşterinin ST'de işaret bekleyen
  // siparişleri sorulur. Tek sipariş varsa seçili gelir; yoksa ya da okunamazsa pencere eskisi gibidir.
  const [st, setSt] = useState<{ leadId: string; orders: StProformaOrderDto[]; picked: number[] } | null>(null);
  const stLeadId = pending?.target === "PROPOSAL" ? pending.lead.id : null;
  useEffect(() => {
    if (!stLeadId) return;
    let live = true;
    pipelineApi
      .stProformaOrders(stLeadId)
      .then((r) => {
        if (live) setSt({ leadId: stLeadId, orders: r.orders, picked: r.orders.length === 1 ? [r.orders[0]!.id] : [] });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [stLeadId]);
  // Yalnız açık pencerenin lead'ine ait yanıt kullanılır.
  const stOrders = st && st.leadId === stLeadId ? st.orders : [];
  const stPicked = st && st.leadId === stLeadId ? st.picked : [];
  // Yönetici geri çekmesi (2026-11-24): onay penceresi; ek bilgi istenmez.
  const [back, setBack] = useState<{ lead: LeadDto; target: StageCodeDto } | null>(null);

  const submit = useCallback(
    async (lead: LeadDto, body: ChangeStageBody, attach: readonly File[] = []): Promise<boolean> => {
      setSaving(true);
      try {
        const r = await pipelineApi.changeStage(lead.id, body);
        if (attach.length) {
          const failed = await uploadAll(lead.id, attach);
          if (failed.length) toast(t("attach.failedSaved", { names: failed.join(", ") }), { bad: true });
        }
        const name = ref?.stages.find((s) => s.code === body.target);
        toast(t("stage.changed", { stage: name ? refName(lang, "stage", name) : body.target }), {
          action: {
            label: t("stage.undo"),
            run: () =>
              pipelineApi
                .undo(lead.id)
                .then((u) => {
                  toast(t("stage.undone"));
                  onChanged(u.lead);
                })
                .catch((e) => toast(errText(e), { bad: true })),
          },
        });
        onChanged(r.lead);
        return true;
      } catch (e) {
        // Liste satırı eskimiş olabilir: sunucu temas istiyorsa aynı pencere kanal ve tarih alanlarıyla açılır.
        if (e instanceof PipelineError && e.code === "stage.contact_required" && !body.contact) {
          setPending({ lead, target: body.target, needContact: true });
        }
        toast(errText(e), { bad: true });
        return false;
      } finally {
        setSaving(false);
      }
    },
    [ref, t, lang, toast, errText, onChanged],
  );

  /** Aşama değiştikten sonra seçilen siparişler ST'de işaretlenir; aşama geri alınsa da işaret kalır. */
  const markStProforma = useCallback(
    async (leadId: string, picked: readonly StProformaOrderDto[]) => {
      if (!picked.length) return;
      const nos = (ids: readonly number[]) =>
        picked
          .filter((o) => ids.includes(o.id))
          .map((o) => o.no)
          .join(", ");
      try {
        const r = await pipelineApi.stProformaSent(
          leadId,
          picked.map((o) => o.id),
        );
        if (r.marked.length) toast(t("stProforma.marked", { nos: nos(r.marked) }));
        if (r.failed.length) toast(t("stProforma.failed", { nos: nos(r.failed) }), { bad: true });
      } catch {
        toast(t("stProforma.failed", { nos: picked.map((o) => o.no).join(", ") }), { bad: true });
      }
    },
    [t, toast],
  );

  const move = useCallback(
    (lead: LeadDto, target: StageCodeDto) => {
      if (lead.currentStage === target) return;
      // Detay ve liste satırı temas özetini taşır; taşımayan çağrıda kararı sunucu verir (`stage.contact_required`).
      // Yönetici aşama kapısından muaftır (2026-12-11): kanal ve tarih sorulmaz.
      const needContact =
        !isAdmin && (ref?.contactStages ?? []).includes(target) && (lead as Partial<LeadListDto>).contact?.count === 0;
      if (needContact || target === "QUALIFIED" || target === "PROPOSAL" || target === "WON" || target === "LOST") {
        setFiles([]);
        setFileTried(false);
        setContact({ type: "call", at: null });
        setSt(null);
        setPending({ lead, target, needContact });
      } else void submit(lead, { target });
    },
    [submit, ref, isAdmin],
  );

  const stageName = (code: StageCodeDto) => {
    const s = ref?.stages.find((x) => x.code === code);
    return s ? refName(lang, "stage", s) : code;
  };

  /** Yalnız yönetici: lead'i daha önce geçtiği bir aşamaya geri çeker (sunucu aynı kuralı uygular). */
  const rollback = useCallback((lead: LeadDto, target: StageCodeDto) => {
    if (lead.currentStage !== target) setBack({ lead, target });
  }, []);

  const confirmRollback = async () => {
    if (!back) return;
    setSaving(true);
    try {
      const r = await pipelineApi.changeStage(back.lead.id, { target: back.target });
      toast(t("stage.rollback.done", { stage: stageName(back.target) }));
      setBack(null);
      onChanged(r.lead);
    } catch (e) {
      toast(errText(e), { bad: true });
    } finally {
      setSaving(false);
    }
  };

  let dialog: ReactNode = null;
  if (back) {
    dialog = (
      <Modal title={t("stage.rollback.title")} onClose={() => setBack(null)} width={440}>
        <p>
          {t("stage.rollback.text", {
            lead: back.lead.fullName,
            from: stageName(back.lead.currentStage),
            to: stageName(back.target),
          })}
        </p>
        <div className="modal-actions">
          <Button onClick={() => setBack(null)}>{t("common.cancel")}</Button>
          <Button variant="pri" loading={saving} onClick={() => void confirmRollback()}>
            {t("stage.rollback.confirm")}
          </Button>
        </div>
      </Modal>
    );
  } else if (pending && ref) {
    const close = () => setPending(null);
    const evidence = evidenceRule(
      pending.needContact ? contact.type : null,
      pending.lead.currentStage,
      pending.target,
      isAdmin,
    );
    const missingFile = evidence.required && !files.length;
    // Gereken dosya yoksa gönderilmez: hata kutuda görünür, odak "Dosya seç" düğmesine gider.
    const tryFile = () => {
      setFileTried(true);
      if (missingFile) {
        fileBtn.current?.scrollIntoView({ block: "nearest" });
        fileBtn.current?.focus();
      }
    };
    const confirm = async (body: ChangeStageBody): Promise<boolean> => {
      tryFile();
      if (missingFile) return false;
      const full: ChangeStageBody = pending.needContact
        ? {
            ...body,
            contact: { type: contact.type, occurredAt: contact.at ? new Date(contact.at).toISOString() : null },
          }
        : body;
      // Sunucu temas isterse `submit` pencereyi alanlarla yeniden açar; o zaman kapatılmaz.
      const done = await submit(pending.lead, full, files);
      if (done) close();
      return done;
    };
    const contactFields = pending.needContact ? (
      <StageContactFields channels={ref.contactChannels} value={contact} disabled={saving} onChange={setContact} />
    ) : null;
    // İlk sıradaki para birimi pencerenin varsayılanıdır: lead'in çalışma para birimi, yoksa görünüm para birimi.
    const first = pending.lead.currency || displayCurrency();
    const currencies = [first, ...ref.currencies.filter((c) => c !== first)];
    const picker = (
      <FilePicker
        files={files}
        onChange={setFiles}
        rules={ref.attachments}
        disabled={saving}
        boxed
        required={evidence.required}
        purpose={t(evidence.purposeKey)}
        showError={fileTried}
        buttonRef={fileBtn}
      />
    );
    const extra = (
      <>
        {contactFields}
        {picker}
      </>
    );
    if (pending.target === "CONTACTED")
      dialog = (
        <ContactedDialog saving={saving} onCancel={close} onConfirm={() => void confirm({ target: "CONTACTED" })}>
          {contactFields}
          {picker}
        </ContactedDialog>
      );
    else if (pending.target === "QUALIFIED")
      dialog = (
        <QualifiedDialog
          statuses={ref.customerStatuses
            .map((x) => x.code)
            .filter((c) => ref.contactRules.statusStages[c] === "QUALIFIED")}
          initialStatus={pending.lead.customerStatus}
          currencies={currencies}
          saving={saving}
          extra={extra}
          onTry={tryFile}
          onCancel={close}
          onConfirm={(body, status) => {
            const lead = pending.lead;
            // Üzerinde çalışılıyor müşteri durumuyla gelir (2026-12-01): aşama geçince durum da yazılır.
            void confirm(body).then((ok) => {
              if (!ok || lead.customerStatus === status) return;
              contactApi
                .setStatus(lead.id, status, { applyStage: false })
                .then(onChanged)
                .catch((e) => toast(errText(e), { bad: true }));
            });
          }}
        />
      );
    else if (pending.target === "PROPOSAL")
      dialog = (
        <ProposalDialog
          currencies={currencies}
          saving={saving}
          extra={
            <>
              <StProformaSection
                orders={stOrders}
                picked={stPicked}
                disabled={saving}
                onToggle={(id, on) =>
                  setSt((s) => s && { ...s, picked: on ? [...s.picked, id] : s.picked.filter((x) => x !== id) })
                }
              />
              {extra}
            </>
          }
          onTry={tryFile}
          onCancel={close}
          onConfirm={(body) => {
            const leadId = pending.lead.id;
            const picked = stOrders.filter((o) => stPicked.includes(o.id));
            void confirm(body).then((ok) => {
              if (ok) void markStProforma(leadId, picked);
            });
          }}
        />
      );
    else if (pending.target === "WON")
      dialog = (
        <WonDialog
          currencies={currencies}
          initial={opts.lastValue?.(pending.lead) ?? null}
          saving={saving}
          extra={extra}
          onTry={tryFile}
          onCancel={close}
          onConfirm={confirm}
        />
      );
    else
      dialog = (
        <LostDialog
          reasons={ref.lostReasons}
          noteOptional={isAdmin}
          saving={saving}
          extra={extra}
          onTry={tryFile}
          onCancel={close}
          onConfirm={confirm}
        />
      );
  }

  return { move, rollback, dialog, saving };
}
