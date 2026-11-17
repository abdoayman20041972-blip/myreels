import { useCallback, useMemo, useState } from 'react';

/**
 * v2.5 — multi-select state for video grids.
 *
 * enter(id?) starts selection (optionally pre-selecting the long-pressed
 * video), toggle flips one id, selectAll replaces the whole set, exit resets
 * everything. The grid consumes `active`/`isSelected`/`onToggle` via the
 * `selection` prop (VideoGrid); the screen renders its own header + bar.
 *
 * v3.0 — HARD CAP of 20 per batch: bulk operations move real files (copy,
 * rename, MediaStore dialogs), and unbounded batches were the reason a
 * "select all" on a big folder froze the UI. Toggles beyond the cap are
 * rejected and raise `limitReached` so the screen can toast once; selectAll
 * keeps the FIRST 20 of the given ids.
 *
 * v6.3 — ANCHOR: enter(id) remembers the long-pressed video as the
 * selection's anchor. The folder grid is sectioned (gallery rows first,
 * app-only rows behind a divider), so "select all" must know WHICH section
 * the user started in to fill the 20-cap from there first (request #3):
 * anchor in «خاص بالتطبيق» -> that section fills the batch first, and the
 * same for regular videos.
 */
export const MAX_SELECTION = 20;

export function useVideoSelection() {
  const [active, setActive] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [limitReached, setLimitReached] = useState(false);
  /** v6.3 — the video the selection started from (long-press). */
  const [anchorId, setAnchorId] = useState<string | null>(null);

  const enter = useCallback((id?: string) => {
    setActive(true);
    setSelected(id ? new Set([id]) : new Set());
    setAnchorId(id ?? null);
    setLimitReached(false);
  }, []);

  const exit = useCallback(() => {
    setActive(false);
    setSelected(new Set());
    setAnchorId(null);
    setLimitReached(false);
  }, []);

  const onToggle = useCallback((id: string) => {
    setSelected((prev) => {
      if (prev.has(id)) {
        setLimitReached(false);
        const next = new Set(prev);
        next.delete(id);
        return next;
      }
      if (prev.size >= MAX_SELECTION) {
        // Full batch: reject the tap and tell the screen (toast once).
        setLimitReached(true);
        return prev;
      }
      setLimitReached(false);
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const selectAll = useCallback((ids: readonly string[]) => {
    setLimitReached(ids.length > MAX_SELECTION);
    setSelected(new Set(ids.slice(0, MAX_SELECTION)));
  }, []);

  /** Clears the limit flag after the screen showed its toast. */
  const clearLimitReached = useCallback(() => setLimitReached(false), []);

  const isSelected = useCallback((id: string) => selected.has(id), [selected]);

  return useMemo(
    () => ({
      active,
      selected,
      count: selected.size,
      maxCount: MAX_SELECTION,
      limitReached,
      anchorId,
      onToggle,
      enter,
      exit,
      selectAll,
      isSelected,
      clearLimitReached,
    }),
    [
      active,
      selected,
      limitReached,
      anchorId,
      onToggle,
      enter,
      exit,
      selectAll,
      isSelected,
      clearLimitReached,
    ],
  );
}
