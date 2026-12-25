import { useCallback, useEffect, useRef } from "react";

/** Runs `fn` once, `ms` after the first of a burst of calls. */
export function useCoalesced(fn: () => void, ms = 250): () => void {
  const ref = useRef(fn);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );
  return useCallback(() => {
    timer.current ??= setTimeout(() => {
      timer.current = null;
      ref.current();
    }, ms);
  }, [ms]);
}
