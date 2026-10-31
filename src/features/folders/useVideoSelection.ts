import { useCallback, useMemo, useState } from 'react';

/**
 * v2.5 — multi-select state for video grids.
 *
 * enter(id?) starts selection (optionally pre-selecting the long-pressed
 * video), toggle flips one id, selectAll replaces the whole set, exit resets
 * everything. The grid consumes `active`/`isSelected`/`onToggle` via the
 * `selection` prop (VideoGrid); the screen renders its own header + bar.
 */
export function useVideoSelection() {
  const [active, setActive] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  const enter = useCallback((id?: string) => {
    setActive(true);
    setSelected(id ? new Set([id]) : new Set());
  }, []);

  const exit = useCallback(() => {
    setActive(false);
    setSelected(new Set());
  }, []);

  const onToggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const selectAll = useCallback((ids: readonly string[]) => {
    setSelected(new Set(ids));
  }, []);

  const isSelected = useCallback((id: string) => selected.has(id), [selected]);

  return useMemo(
    () => ({
      active,
      selected,
      count: selected.size,
      onToggle,
      enter,
      exit,
      selectAll,
      isSelected,
    }),
    [active, selected, onToggle, enter, exit, selectAll, isSelected],
  );
}
