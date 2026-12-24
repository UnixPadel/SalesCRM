import type { ReactNode } from "react";
import { Icon, StatusTag } from "../../components/ui";
import type { CleanupSegmentDto, StageCodeDto } from "../../modules/sales-pipeline/api/dto";
import { StageTag } from "../bits";
import { SEGMENT_ICON, SEGMENT_TONE } from "../cleanup/cleanupView";
import { CustomerStatusTag } from "../contact/LeadSections";

/** Evet/Hayır değerli sütunlar: hücrede çizilen ✓ ve ✕ simgesiyle. */
const TICKED: ReadonlySet<string> = new Set(["mail", "wa", "other", "proposal"]);

/** Süzgeç menüsündeki değer, tablodaki hücresiyle aynı simge ve renkte; işareti olmayan değer düz yazıdır. */
export function FilterValue({ col, value, label }: { col: string; value: string; label: string }): ReactNode {
  if (col === "stage") return <StageTag code={value as StageCodeDto} />;
  if (value === "none") return label;
  if (col === "status") return <CustomerStatusTag status={value} />;
  if (col === "cleanup") {
    const seg = value as CleanupSegmentDto;
    return (
      <StatusTag tone={SEGMENT_TONE[seg]} icon={SEGMENT_ICON[seg]}>
        {label}
      </StatusTag>
    );
  }
  if (col === "last" && value === "never") {
    return (
      <StatusTag tone="bad" icon="warn">
        {label}
      </StatusTag>
    );
  }
  if (col === "next" && value === "no") {
    return (
      <StatusTag tone="bad" icon="clock">
        {label}
      </StatusTag>
    );
  }
  const mark =
    col === "next"
      ? value === "overdue"
        ? { icon: "warn", tone: "ll-due is-overdue" }
        : value === "chain"
          ? { icon: "bell", tone: "ll-chain" }
          : null
      : col === "warn" && value === "yes"
        ? { icon: "warn", tone: "inline-warn" }
        : TICKED.has(col) && (value === "yes" || value === "replied")
          ? { icon: "check", tone: "yes" }
          : TICKED.has(col) && value === "no"
            ? { icon: "x", tone: "no" }
            : null;
  if (!mark) return label;
  return (
    <span className="th-val">
      <span className={mark.tone}>
        <Icon name={mark.icon} size={14} />
      </span>
      {label}
    </span>
  );
}
