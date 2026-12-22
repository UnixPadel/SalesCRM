import { createPortal } from "react-dom";
import { Button } from "../../components/ui";
import { useLang } from "../../i18n";

export type BulkOp = "lost" | "stage" | "assign";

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
        <Button variant="danger" icon="ban" onClick={() => onOp("lost")}>
          {t("bulk.lost")}
        </Button>
        <Button icon="move" onClick={() => onOp("stage")}>
          {t("bulk.stage")}
        </Button>
        {canAssign && (
          <Button icon="user" onClick={() => onOp("assign")}>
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
