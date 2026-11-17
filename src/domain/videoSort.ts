/**
 * Folder-detail sorting (Phase 5) — PURE logic.
 *
 * The folder grid used to be hard-wired to file_created_at descending.
 * With resume-capable libraries (Phase 4) folders now hold movies and
 * episodes, where "newest first" is rarely what you want. The sort chip
 * cycles through four modes; 'newest' keeps the previous behavior as the
 * default so nothing changes for existing users.
 *
 * sortVideos never mutates the input array (React state flows through it)
 * and breaks ties deterministically (same-second camera bursts are common)
 * so the grid never shuffles between renders.
 */

import type { VideoRow } from '../data/types';

export type SortMode = 'newest' | 'oldest' | 'name' | 'duration';

/** Cycle order of the sort chip. */
export const SORT_MODES: readonly SortMode[] = ['newest', 'oldest', 'name', 'duration'] as const;

export function nextSortMode(mode: SortMode): SortMode {
  const index = SORT_MODES.indexOf(mode);
  return SORT_MODES[(index + 1) % SORT_MODES.length];
}

/**
 * v4.1 — folder sectioning: split an already-sorted list into the gallery
 * group (is_private=0) and the app-only group (is_private=1), PRESERVING the
 * relative order inside each. The folder grid renders the regular group
 * first, then a full-width divider, then the app-only group — one view, not
 * two folders. Stability matters: the input comes from sortVideos, so each
 * group keeps the user's chosen sort.
 */
export function partitionAppOnly<T extends Pick<VideoRow, 'is_private'>>(
  list: readonly T[],
): { regular: T[]; appOnly: T[] } {
  const regular: T[] = [];
  const appOnly: T[] = [];
  for (const v of list) {
    if (v.is_private === 1) {
      appOnly.push(v);
    } else {
      regular.push(v);
    }
  }
  return { regular, appOnly };
}

/**
 * v6.3 — SELECTION PRIORITY (request #3) — PURE logic.
 *
 * The folder grid shows regular videos first and «خاص بالتطبيق» videos behind
 * a divider, but "select all" fills its 20-slot batch from ONE flat list — so
 * a user long-pressing inside the app-only section and hitting "تحديد الكل"
 * used to get ~20 REGULAR videos instead. This orders the ids so the ANCHOR's
 * own section fills the batch first, starting with the anchor itself:
 *
 *  - anchor is app-only  -> [anchor, ...other app-only, ...regular]
 *  - anchor is regular   -> [anchor, ...other regular, ...appOnly]
 *  - no anchor           -> grid order (regular first), unchanged behavior
 *
 * Combined with useVideoSelection's cap (first 20 kept), an anchor among 30
 * app-only videos selects the anchor + the first 19 app-only siblings; a
 * small app-only section spills over into regular videos only after it runs
 * out — "select all" still means all when the folder fits in 20.
 */
export function prioritizeSelectionIds(
  regularIds: readonly string[],
  appOnlyIds: readonly string[],
  anchorId: string | null | undefined,
): string[] {
  if (!anchorId) {
    return [...regularIds, ...appOnlyIds];
  }
  if (appOnlyIds.includes(anchorId)) {
    return [
      anchorId,
      ...appOnlyIds.filter((id) => id !== anchorId),
      ...regularIds,
    ];
  }
  return [
    anchorId,
    ...regularIds.filter((id) => id !== anchorId),
    ...appOnlyIds,
  ];
}

/** Filename comparison with the app's Arabic locale (matches the folders tab). */
function byName(a: string, b: string): number {
  return a.localeCompare(b, 'ar', { numeric: true, sensitivity: 'base' });
}

/**
 * Returns a NEW array sorted for the given mode.
 *  - newest:  file_created_at desc, ties by filename asc
 *  - oldest:  file_created_at asc, ties by filename asc
 *  - name:    filename asc (Arabic-aware, numeric so "2" < "10")
 *  - duration: duration_ms desc, ties by filename asc
 */
export function sortVideos<T extends Pick<VideoRow, 'filename' | 'file_created_at' | 'duration_ms'>>(
  list: readonly T[],
  mode: SortMode,
): T[] {
  const sorted = [...list];
  switch (mode) {
    case 'oldest':
      sorted.sort(
        (a, b) => a.file_created_at - b.file_created_at || byName(a.filename, b.filename),
      );
      break;
    case 'name':
      sorted.sort((a, b) => byName(a.filename, b.filename));
      break;
    case 'duration':
      sorted.sort(
        (a, b) => b.duration_ms - a.duration_ms || byName(a.filename, b.filename),
      );
      break;
    case 'newest':
    default:
      sorted.sort(
        (a, b) => b.file_created_at - a.file_created_at || byName(a.filename, b.filename),
      );
      break;
  }
  return sorted;
}
