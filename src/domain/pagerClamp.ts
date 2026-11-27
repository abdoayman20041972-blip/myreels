/**
 * One page per swipe. A hard fling on Android can carry a snapping list past
 * several pages; the page a drag may end on is limited to one step from the
 * page it started on. Pure, no I/O.
 */
export function clampPageIndex(start: number, landed: number, lastIndex: number): number {
  const lo = Math.max(0, start - 1);
  const hi = Math.min(lastIndex, start + 1);
  return Math.min(hi, Math.max(lo, landed));
}
