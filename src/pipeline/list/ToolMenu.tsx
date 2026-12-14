import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "../../components/ui";

/**
 * Lead listesi araç menüsü ("Sütunlar", "Diğer"): düğme ve altında açılan kutu. Dışarı basınca ve Esc ile kapanır
 * (Esc odağı düğmeye döndürür). İçindeki düğme satırına basınca kapanır, onay kutusu menüyü açık bırakır.
 */
export function ToolMenu({
  icon,
  label,
  badge,
  busy,
  className,
  children,
}: {
  icon?: string;
  label: string;
  badge?: ReactNode;
  busy?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (box.current?.open && !box.current.contains(e.target as Node)) box.current.open = false;
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !box.current?.open) return;
      box.current.open = false;
      box.current.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, []);
  return (
    <details className={"menu-dd" + (className ? " " + className : "")} ref={box}>
      <summary className="btn btn-sec btn-md" aria-busy={busy || undefined}>
        {busy ? <span className="spinner" aria-hidden="true" /> : icon && <Icon name={icon} size={16} />}
        {label}
        {badge}
        <Icon name="chevron" size={14} />
      </summary>
      <div
        className="pop"
        onClick={(e) => {
          if (box.current && (e.target as Element).closest("button")) box.current.open = false;
        }}
      >
        {children}
      </div>
    </details>
  );
}
