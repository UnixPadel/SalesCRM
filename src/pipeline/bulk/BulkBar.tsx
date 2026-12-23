import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, Icon } from "../../components/ui";
import { useLang } from "../../i18n";
import type { StageCodeDto } from "../../modules/sales-pipeline/api/dto";
import { stageLook, statusLook } from "../choiceLook";
import { useReference } from "../hooks";
import { ToneMenu, type ToneOption } from "../ToneMenu";
import { BULK_TARGETS } from "./selection";

/** Çubukta seçilen işlem; aşama ve müşteri durumu menüden seçilmiş gelir. */
export type BulkOp =
  | { kind: "lost" }
  | { kind: "stage"; target: StageCodeDto }
  | { kind: "status"; status: string | null }
  | { kind: "assign" };

/** Menü açan düğme: seçenekler renkli ve simgeli, çubuğun üstünde açılır. */
function MenuButton({
  icon,
  label,
  options,
  onPick,
}: {
  icon: string;
  label: string;
  options: readonly ToneOption[];
  onPick: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={btn}
        type="button"
        className="btn btn-sec btn-md"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name={icon} /> {label} <Icon name="chevron" size={14} />
      </button>
      {open && <ToneMenu anchor={btn} label={label} options={options} onPick={onPick} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * Seçim çubuğu: en az bir lead seçiliyken ekranın altında sabit durur. `body`'ye çizilir; lead listesinin kapsayıcısı
 * (container-type) sabit konumu kendine bağlardı.
 */
export function BulkBar({
  count,
  offerAll,
  canAssign,
  onAll,
  onOp,
  onClear,
}: {
  count: number;
  /** Bütün sayfalardaki seçilebilir lead sayısı; verilirse "tamamını seç" çıkar. */
  offerAll: number | null;
  /** Sorumlu değiştirme yalnız yöneticide. */
  canAssign: boolean;
  onAll: () => void;
  onOp: (op: BulkOp) => void;
  onClear: () => void;
}) {
  const { t } = useLang();
  const { ref, stageName } = useReference();
  return createPortal(
    <div className="bulk-bar" role="region" aria-label={t("bulk.bar")}>
      <div className="bulk-count">
        <strong aria-live="polite">{t("bulk.count", { n: count })}</strong>
        {offerAll !== null && (
          <button type="button" className="link-btn" onClick={onAll}>
            {t("bulk.selectFiltered", { n: offerAll })}
          </button>
        )}
      </div>
      <div className="bulk-acts">
        <Button variant="danger" icon="ban" onClick={() => onOp({ kind: "lost" })}>
          {t("bulk.lost")}
        </Button>
        <MenuButton
          icon="move"
          label={t("bulk.stage")}
          options={BULK_TARGETS.map((c) => ({ value: c, label: stageName(c), look: stageLook(c) }))}
          onPick={(v) => onOp({ kind: "stage", target: v as StageCodeDto })}
        />
        <MenuButton
          icon="tag"
          label={t("bulk.status")}
          options={[
            ...(ref?.customerStatuses ?? []).map((s) => ({
              value: s.code,
              label: t(`customerStatus.${s.code}`),
              look: statusLook(s.code),
            })),
            { value: "", label: t("customerStatus.none"), look: statusLook(null) },
          ]}
          onPick={(v) => onOp({ kind: "status", status: v || null })}
        />
        {canAssign && (
          <Button icon="user" onClick={() => onOp({ kind: "assign" })}>
            {t("bulk.assign")}
          </Button>
        )}
        <Button variant="ghost" icon="x" onClick={onClear}>
          {t("bulk.clear")}
        </Button>
      </div>
    </div>,
    document.body,
  );
}
