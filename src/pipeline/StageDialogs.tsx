import { useState, type ReactNode } from "react";
import { Button, Field, Modal } from "../components/ui";
import { refName, useLang } from "../i18n";
import type { ActivityTypeDto, ChangeStageBody, ReferenceDto } from "../modules/sales-pipeline/api/dto";
import { toLocalInput } from "./contact/dialogState";

/** Aşamaya özel pencereler (Genel plan, satışçı arayüzü 3): ek bilgi yalnız gereken aşamada istenir. */

/** Nitelikli ayrıntılarının ön denetimi (sunucu aynı kuralı uygular): eksik alanların listesi. */
export function qualificationProblems(d: {
  amount: string;
  site: string;
  months: string;
  month: string;
}): ("budget" | "site" | "install")[] {
  const out: ("budget" | "site" | "install")[] = [];
  if (!(parseAmount(d.amount) > 0)) out.push("budget");
  if (!d.site.trim()) out.push("site");
  const m = Number(d.months);
  const monthsOk = d.months.trim() !== "" && Number.isInteger(m) && m >= 1 && m <= 12;
  const monthOk = /^\d{4}-(0[1-9]|1[0-2])$/.test(d.month);
  // Tam olarak biri: ay sayısı ya da belli ay.
  if (d.months.trim() !== "" ? !monthsOk || d.month !== "" : !monthOk) out.push("install");
  return out;
}

/**
 * Üzerinde çalışılıyor (2026-12-01, ADR-0017): müşterinin durumu sorulur (olumlu durumlar; lead'in durumu yoksa "İlgili"
 * önseçili). Üç soru kalktı; bütçe, proje yeri ve kurulum zamanı isteğe bağlıdır, yazılırsa üçü birlikte (sunucu aynı
 * kuralı uygular).
 */
export function QualifiedDialog({
  statuses,
  initialStatus,
  currencies,
  saving,
  extra,
  onTry,
  onCancel,
  onConfirm,
}: {
  /** Lead'i Üzerinde çalışılıyor yapan durumlar (`contactRules.statusStages`). */
  statuses: string[];
  initialStatus: string | null;
  currencies: string[];
  saving: boolean;
  /** Pencerenin altına eklenen bölüm (dosya ekleme). */
  extra?: ReactNode;
  /** Onaya basılınca pencerenin kendi denetiminden önce çağrılır: dosya hatası alan hatalarıyla birlikte görünür. */
  onTry?: () => void;
  onCancel: () => void;
  onConfirm: (body: ChangeStageBody, status: string) => void;
}) {
  const { t } = useLang();
  const [status, setStatus] = useState(
    initialStatus && statuses.includes(initialStatus) ? initialStatus : (statuses[0] ?? "interested"),
  );
  const [tried, setTried] = useState(false);
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState(currencies[0] ?? "EUR");
  const [site, setSite] = useState("");
  const [months, setMonths] = useState("");
  const [month, setMonth] = useState("");
  const anyDetail = !!(amount.trim() || site.trim() || months.trim() || month);
  const problems = anyDetail ? qualificationProblems({ amount, site, months, month }) : [];
  const bad = (f: "budget" | "site" | "install") => tried && problems.includes(f);
  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

  return (
    <Modal title={t("dialog.qualified.title")} onClose={onCancel}>
      <p className="lede">{t("dialog.qualified.lede")}</p>
      <Field label={t("customerStatus.label")}>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-required="true">
          {statuses.map((s) => (
            <option key={s} value={s}>
              {t(`customerStatus.${s}`)}
            </option>
          ))}
        </select>
      </Field>
      <fieldset className="qa-list">
        <legend className="field-l">{t("dialog.qualified.details")}</legend>
        <MoneyFields
          currencies={currencies}
          amountLabel={t("qual.budget")}
          amountBadge={t("form.notRequired")}
          amount={amount}
          currency={currency}
          error={bad("budget") ? t("qual.err.budget") : ""}
          errorId="qual-budget-err"
          onAmount={setAmount}
          onCurrency={setCurrency}
        />
        <Field
          label={t("qual.site")}
          badge={t("form.notRequired")}
          error={bad("site") ? t("qual.err.site") : ""}
          errorId="qual-site-err"
        >
          <input
            value={site}
            maxLength={200}
            placeholder={t("qual.sitePh")}
            onChange={(e) => setSite(e.target.value)}
          />
        </Field>
        <div className="won-row">
          <Field label={t("qual.installMonths")} badge={t("form.notRequired")}>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={12}
              step={1}
              value={months}
              onChange={(e) => {
                setMonths(e.target.value);
                if (e.target.value) setMonth("");
              }}
            />
          </Field>
          <Field label={t("qual.installMonth")} badge={t("form.notRequired")}>
            <input
              type="month"
              min={thisMonth}
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                if (e.target.value) setMonths("");
              }}
            />
          </Field>
        </div>
        {bad("install") && (
          <p className="field-err" role="alert" id="qual-install-err">
            {t("qual.err.install")}
          </p>
        )}
      </fieldset>
      {extra}
      <div className="modal-actions">
        <Button onClick={onCancel}>{t("common.cancel")}</Button>
        <Button
          variant="pri"
          loading={saving}
          onClick={() => {
            onTry?.();
            setTried(true);
            if (problems.length) return;
            onConfirm(
              {
                target: "QUALIFIED",
                ...(anyDetail
                  ? {
                      qualificationDetails: {
                        budgetAmount: parseAmount(amount),
                        budgetCurrency: currency,
                        site: site.trim(),
                        installMonths: months.trim() ? Number(months) : null,
                        installMonth: months.trim() ? null : month,
                      },
                    }
                  : {}),
              },
              status,
            );
          }}
        >
          {t("dialog.qualified.confirm")}
        </Button>
      </div>
    </Modal>
  );
}

export type MoneyValue = { amount: number; currency: string };

/** Tutar + para birimi girişi; Teklif ve Kazanıldı pencereleri paylaşır. */
function MoneyFields({
  currencies,
  amountLabel,
  amountBadge,
  amount,
  currency,
  error,
  errorId,
  onAmount,
  onCurrency,
}: {
  currencies: string[];
  /** Tutar alanının etiketi; verilmezse "Tutar". */
  amountLabel?: string;
  /** Tutar etiketinin rozeti (ör. "Zorunlu değil"). */
  amountBadge?: string;
  amount: string;
  currency: string;
  error: string;
  errorId: string;
  onAmount: (v: string) => void;
  onCurrency: (v: string) => void;
}) {
  const { t } = useLang();
  return (
    <div className="won-row">
      <Field label={amountLabel ?? t("dialog.won.amount")} badge={amountBadge} error={error} errorId={errorId}>
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          value={amount}
          onChange={(e) => onAmount(e.target.value)}
        />
      </Field>
      <Field label={t("dialog.won.currency")}>
        <select value={currency} onChange={(e) => onCurrency(e.target.value)}>
          {currencies.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </Field>
    </div>
  );
}

function parseAmount(s: string): number {
  return Number(s.replace(",", "."));
}

/** Teklif tutarı isteğe bağlıdır: boş geçilebilir, girildiyse sıfırdan büyük olmalı. */
export function ProposalDialog({
  currencies,
  saving,
  extra,
  onTry,
  onCancel,
  onConfirm,
}: {
  currencies: string[];
  saving: boolean;
  /** Pencerenin altına eklenen bölüm (dosya ekleme). */
  extra?: ReactNode;
  /** Onaya basılınca pencerenin kendi denetiminden önce çağrılır: dosya hatası alan hatalarıyla birlikte görünür. */
  onTry?: () => void;
  onCancel: () => void;
  onConfirm: (body: ChangeStageBody) => void;
}) {
  const { t } = useLang();
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState(currencies[0] ?? "EUR");
  const [tried, setTried] = useState(false);
  const empty = amount.trim() === "";
  const n = parseAmount(amount);
  const valid = empty || n > 0;
  const err = tried && !valid ? t("dialog.proposal.amountErr") : "";
  return (
    <Modal title={t("dialog.proposal.title")} onClose={onCancel} width={420}>
      <p className="lede">{t("dialog.proposal.lede")}</p>
      <MoneyFields
        currencies={currencies}
        amount={amount}
        currency={currency}
        error={err}
        errorId="proposal-err"
        onAmount={setAmount}
        onCurrency={setCurrency}
      />
      {extra}
      <div className="modal-actions">
        <Button onClick={onCancel}>{t("common.cancel")}</Button>
        <Button
          variant="pri"
          loading={saving}
          onClick={() => {
            onTry?.();
            setTried(true);
            if (valid) onConfirm({ target: "PROPOSAL", value: empty ? null : { amount: n, currency } });
          }}
        >
          {t("dialog.proposal.confirm")}
        </Button>
      </div>
    </Modal>
  );
}

export function WonDialog({
  currencies,
  initial,
  saving,
  extra,
  onTry,
  onCancel,
  onConfirm,
}: {
  currencies: string[];
  /** Son teklif tutarı; varsa alan dolu gelir, satışçı yalnız onaylar ya da düzeltir. */
  initial?: MoneyValue | null;
  saving: boolean;
  /** Pencerenin altına eklenen bölüm (dosya ekleme). */
  extra?: ReactNode;
  /** Onaya basılınca pencerenin kendi denetiminden önce çağrılır: dosya hatası alan hatalarıyla birlikte görünür. */
  onTry?: () => void;
  onCancel: () => void;
  onConfirm: (body: ChangeStageBody) => void;
}) {
  const { t } = useLang();
  const [amount, setAmount] = useState(initial ? String(initial.amount) : "");
  const [currency, setCurrency] = useState(initial?.currency ?? currencies[0] ?? "EUR");
  const [tried, setTried] = useState(false);
  const n = parseAmount(amount);
  const err = tried && !(n > 0) ? t("dialog.won.amountErr") : "";
  return (
    <Modal title={t("dialog.won.title")} onClose={onCancel} width={420}>
      <p className="lede">{t("dialog.won.lede")}</p>
      <MoneyFields
        currencies={currencies}
        amount={amount}
        currency={currency}
        error={err}
        errorId="won-err"
        onAmount={setAmount}
        onCurrency={setCurrency}
      />
      {extra}
      <div className="modal-actions">
        <Button onClick={onCancel}>{t("common.cancel")}</Button>
        <Button
          variant="won"
          icon="trophy"
          loading={saving}
          onClick={() => {
            onTry?.();
            setTried(true);
            if (n > 0) onConfirm({ target: "WON", value: { amount: n, currency } });
          }}
        >
          {t("dialog.won.confirm")}
        </Button>
      </div>
    </Modal>
  );
}

export function LostDialog({
  reasons,
  initialReason,
  noteOptional = false,
  saving,
  extra,
  onTry,
  onCancel,
  onConfirm,
}: {
  reasons: ReferenceDto["lostReasons"];
  /** Seçili gelecek neden ("İlgisiz" durumundan açılınca); listede yoksa hiçbiri seçili gelmez. */
  initialReason?: string | undefined;
  /** Yönetici (2026-12-11): açıklama isteğe bağlıdır; neden yine zorunludur. */
  noteOptional?: boolean;
  saving: boolean;
  /** Pencerenin altına eklenen bölüm (dosya ekleme). */
  extra?: ReactNode;
  /** Onaya basılınca pencerenin kendi denetiminden önce çağrılır: dosya hatası alan hatalarıyla birlikte görünür. */
  onTry?: () => void;
  onCancel: () => void;
  onConfirm: (body: ChangeStageBody) => void;
}) {
  const { t, lang } = useLang();
  const [code, setCode] = useState(reasons.some((r) => r.code === initialReason) ? (initialReason ?? "") : "");
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const err = tried && !code ? t("dialog.lost.reasonErr") : "";
  const noteErr = tried && !noteOptional && !note.trim() ? t("dialog.lost.noteErr") : "";
  return (
    <Modal title={t("dialog.lost.title")} onClose={onCancel}>
      <p className="lede">{t("dialog.lost.lede")}</p>
      <fieldset className="reason-list" aria-describedby={err ? "lost-err" : undefined}>
        <legend className="field-l">{t("dialog.lost.reason")}</legend>
        {reasons.map((r) => (
          <label key={r.code} className={"reason" + (code === r.code ? " on" : "")}>
            <input type="radio" name="lost-reason" checked={code === r.code} onChange={() => setCode(r.code)} />
            {refName(lang, "reason", r)}
          </label>
        ))}
      </fieldset>
      {err && (
        <p className="field-err" id="lost-err" role="alert">
          {err}
        </p>
      )}
      <Field label={t("dialog.lost.note")} error={noteErr} errorId="lost-note-err">
        <textarea
          rows={3}
          maxLength={500}
          value={note}
          aria-required={!noteOptional}
          placeholder={t("dialog.lost.notePh")}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
      {extra}
      <div className="modal-actions">
        <Button onClick={onCancel}>{t("common.cancel")}</Button>
        <Button
          variant="danger"
          loading={saving}
          onClick={() => {
            onTry?.();
            setTried(true);
            if (code && (noteOptional || note.trim()))
              onConfirm({ target: "LOST", lostReasonCode: code, lostNote: note.trim() });
          }}
        >
          {t("dialog.lost.confirm")}
        </Button>
      </div>
    </Modal>
  );
}

/**
 * Aşama kapısı (2026-11-24): lead'in hiç temas kaydı yokken İletişim kuruldu / Nitelikli / Teklif / Kazanıldı'ya
 * geçilirse aşama penceresi müşteriye hangi kanaldan ve ne zaman ulaşıldığını sorar; temas aşamayla birlikte yazılır.
 */
export function StageContactFields({
  channels,
  value,
  disabled,
  onChange,
}: {
  channels: ActivityTypeDto[];
  value: { type: ActivityTypeDto; at: string | null };
  disabled?: boolean;
  onChange: (v: { type: ActivityTypeDto; at: string | null }) => void;
}) {
  const { t } = useLang();
  const now = toLocalInput(new Date().toISOString());
  return (
    <fieldset className="stage-contact">
      <legend className="field-l">{t("stage.contact.title")}</legend>
      <p className="muted">{t("stage.contact.help")}</p>
      <div className="won-row">
        <Field label={t("contact.channel")}>
          <select
            value={value.type}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, type: e.target.value as ActivityTypeDto })}
          >
            {channels.map((c) => (
              <option key={c} value={c}>
                {t(`activity.type.${c}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("contact.when")}>
          <input
            type="datetime-local"
            max={now}
            value={value.at ?? now}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, at: e.target.value || null })}
          />
        </Field>
      </div>
    </fieldset>
  );
}

/** "İletişim kuruldu" normalde penceresiz geçer; bu pencere yalnız temas kaydı olmayan lead'de açılır. */
export function ContactedDialog({
  saving,
  children,
  onCancel,
  onConfirm,
}: {
  saving: boolean;
  children: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useLang();
  return (
    <Modal title={t("dialog.contacted.title")} onClose={onCancel} width={420}>
      {children}
      <div className="modal-actions">
        <Button onClick={onCancel}>{t("common.cancel")}</Button>
        <Button variant="pri" loading={saving} onClick={onConfirm}>
          {t("dialog.contacted.confirm")}
        </Button>
      </div>
    </Modal>
  );
}
