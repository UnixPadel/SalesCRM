import { useEffect, useRef, type ReactNode } from "react";

/** Seçim kutucuğu: yazısız hâlinde etiket ekran okuyucuya kalır; `state="some"` yarı işaretli görünür. */
export function SelectBox({
  state,
  label,
  children,
  className,
  onChange,
}: {
  state: "none" | "some" | "all";
  /** Ekran okuyucu metni ve ipucu. */
  label: string;
  /** Kutucuğun yanında görünen yazı. */
  children?: ReactNode;
  className?: string;
  onChange: (on: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === "some";
  }, [state]);
  return (
    <label className={"sel-box" + (className ? " " + className : "")} title={children ? undefined : label}>
      <input
        ref={ref}
        type="checkbox"
        aria-label={label}
        checked={state === "all"}
        // Yarı işaretli kutuya basmak kalanları da seçer.
        onChange={() => onChange(state !== "all")}
      />
      {children && <span>{children}</span>}
    </label>
  );
}
