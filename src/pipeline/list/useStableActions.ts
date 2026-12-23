import { useLayoutEffect, useRef, useState } from "react";

/**
 * Her çizimde yeniden yazılan işlevleri, kimliği hiç değişmeyen bir nesneyle verir; çağrı her zaman son çizimdekine
 * gider. Böylece işlevler `memo` ile korunan yüzlerce satırı yeniden çizdirmez. Yalnız olaylardan çağrılır.
 */
export function useStableActions<T extends object>(actions: T): T {
  const latest = useRef(actions);
  useLayoutEffect(() => {
    latest.current = actions;
  });
  const [stable] = useState(() => {
    const call =
      (key: keyof T) =>
      (...args: unknown[]) =>
        (latest.current[key] as (...a: unknown[]) => unknown)(...args);
    return Object.fromEntries(Object.keys(actions).map((k) => [k, call(k as keyof T)])) as T;
  });
  return stable;
}
