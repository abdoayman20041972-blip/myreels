import { useEffect, useState } from 'react';

/**
 * v5.6 — debounced mirror of a fast-changing value.
 *
 * The library search used to run the Arabic-normalizing matcher over the
 * WHOLE videos Map on every keystroke; feeding the memo a debounced query
 * keeps typing smooth on huge libraries while the field itself stays
 * instant. Reset to the raw value when it becomes empty so clearing the
 * field snaps the grid back immediately.
 */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
