import type { KeyboardEvent } from "react";

/**
 * Sekme listesinde klavye: oklar (Arapçada ters yönde), Home ve End, yalnız o `role="tablist"` içinde gezer ve vardığı
 * sekmeyi açar. Açık olmayan sekmelere `tabIndex={-1}` verilir.
 */
export function onTabKey(e: KeyboardEvent<HTMLElement>) {
  const tabs = [...(e.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
  const i = tabs.indexOf(e.currentTarget);
  if (i < 0) return;
  const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
  const last = tabs.length - 1;
  const next =
    e.key === "Home"
      ? 0
      : e.key === "End"
        ? last
        : e.key === (rtl ? "ArrowLeft" : "ArrowRight")
          ? (i + 1) % tabs.length
          : e.key === (rtl ? "ArrowRight" : "ArrowLeft")
            ? (i + last) % tabs.length
            : null;
  if (next === null) return;
  e.preventDefault();
  tabs[next]!.focus();
  tabs[next]!.click();
}
