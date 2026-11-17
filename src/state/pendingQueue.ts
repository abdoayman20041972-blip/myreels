/**
 * v6.3 — hand an EXPLICITLY ORDERED queue from a launcher screen to the feed.
 *
 * Route params cannot carry a whole video list (search results, a folder
 * grid), so the launcher stages it here right before router.push and the
 * FeedScreen consumes it on mount. takePendingFeedQueue() is DESTRUCTIVE:
 * the payload is read exactly once, so a later remount (tab switches, state
 * restore after process death) cleanly falls back to the scope-based queue
 * instead of replaying a stale list.
 */

export type PendingFeedQueue = {
  /** Ordered video ids — the exact list the user was looking at. */
  ids: string[];
};

let pending: PendingFeedQueue | null = null;

/** Stage an ordered queue for the feed route being pushed next. */
export function stagePendingFeedQueue(ids: readonly string[]): void {
  pending = { ids: [...ids] };
}

/** Read and CLEAR the staged queue (one-shot). null when nothing is staged. */
export function takePendingFeedQueue(): PendingFeedQueue | null {
  const q = pending;
  pending = null;
  return q;
}

/** Test/inspection helper — the staged payload without consuming it. */
export function peekPendingFeedQueue(): PendingFeedQueue | null {
  return pending;
}
