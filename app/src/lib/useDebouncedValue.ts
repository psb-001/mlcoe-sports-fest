import { useEffect, useState } from "react";

/**
 * Returns a debounced copy of `value` that settles after `delayMs` ms without
 * updates. Keeps TanStack Query search hooks smooth without redundant fetches.
 */
export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);

  return debounced;
}
