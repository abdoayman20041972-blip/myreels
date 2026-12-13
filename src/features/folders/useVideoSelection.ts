import { useCallback, useMemo, useState } from 'react';
import { MAX_SELECTION_CAP } from '@/domain/selectionCap';
import { useSelectionCapStore } from '@/state/selectionCapStore';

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
export const MAX_SELECTION = MAX_SELECTION_CAP;

export function useVideoSelection() {
  // 8.2.0 — the cap is the user's now (Settings > المكتبة, default 20). The
  // constant above stays as the hard ceiling for callers and tests.
  const cap = useSelectionCapStore((s) => s.cap);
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
      if (prev.size >= cap) {
        // Full batch: reject the tap and tell the screen (toast once).
        setLimitReached(true);
        return prev;
      }
      setLimitReached(false);
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, [cap]);

  const selectAll = useCallback((ids: readonly string[]) => {
    // 8.2.0 — «تحديد الكل» takes EXACTLY the cap and says nothing: the header
    // count already shows how many are selected. The old version raised the
    // limit toast here, which read as an error for a deliberate action.
    setLimitReached(false);
    setSelected(new Set(ids.slice(0, cap)));
  }, [cap]);

  /** Clears the limit flag after the screen showed its toast. */
  const clearLimitReached = useCallback(() => setLimitReached(false), []);

  const isSelected = useCallback((id: string) => selected.has(id), [selected]);

  return useMemo(
    () => ({
      active,
      selected,
      count: selected.size,
      maxCount: cap,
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
      cap,
    ],
  );
}
