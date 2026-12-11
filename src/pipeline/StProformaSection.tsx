import { fmtDate } from "../components/ui";
import { useLang } from "../i18n";
import type { StProformaOrderDto } from "../modules/sales-pipeline/api/dto.stProforma";

/**
 * Sıcak lead penceresinin UnixPadelST bölümü (2026-12-10): bu müşterinin öteki programda onaylanmış ve "Proforma
 * gönderildi" işaretini bekleyen siparişleri. Seçilenler aşama değişince orada işaretlenir. Bekleyen yoksa bölüm
 * hiç çizilmez; pencere eskisi gibidir.
 */
export function StProformaSection({
  orders,
  picked,
  disabled,
  onToggle,
}: {
  orders: readonly StProformaOrderDto[];
  picked: readonly number[];
  disabled?: boolean;
  onToggle: (id: number, on: boolean) => void;
}) {
  const { t } = useLang();
  if (!orders.length) return null;
  return (
    <fieldset className="stage-contact">
      <legend className="field-l">{t("dialog.proposal.st.title")}</legend>
      <p className="muted">{t("dialog.proposal.st.help")}</p>
      {orders.map((o) => (
        <label key={o.id} className="check">
          <input
            type="checkbox"
            checked={picked.includes(o.id)}
            disabled={disabled}
            onChange={(e) => onToggle(o.id, e.target.checked)}
          />
          <span>
            {t(o.kind === "quote" ? "dialog.proposal.st.quote" : "dialog.proposal.st.order", { no: o.no })}
            {o.approvedAt && (
              <span className="muted"> · {t("dialog.proposal.st.approved", { date: fmtDate(o.approvedAt) })}</span>
            )}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
