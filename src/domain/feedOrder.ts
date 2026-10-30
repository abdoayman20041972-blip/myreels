/**
 * Feed queue building (plan 5.5) — PURE logic.
 */

export type FeedScopeType = 'general' | 'folder' | 'liked' | 'hidden';

export type QueueVideo = {
  id: string;
  isMissing: boolean;
  /** v2.1: lives in the hidden folder (is_hidden = 1). */
  isHidden: boolean;
  isSeen: boolean;
  liked: boolean;
  likedAt: number | null;
  seenAt: number | null;
  fileCreatedAt: number;
};

/**
 * Deterministic PRNG (mulberry32) for the seeded shuffle.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** In-place seeded Fisher-Yates shuffle; returns the same array. */
export function seededShuffle<T>(items: T[], seed: number): T[] {
  const rand = mulberry32(seed);
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}

/**
 * buildQueue(videos, scope, seed, startVideoId?, options?) -> array of ids.
 *
 * - general: unseen shuffled (seeded), then seen by seen_at ascending.
 *   With options.hideWatched the seen block is dropped (unseen-only feed).
 * - folder:  unseen by file_created_at descending, then seen by seen_at ascending.
 * - liked:   liked_at descending, regardless of seen.
 * - hidden:  only is_hidden videos, same ordering as the folder branch
 *            (unseen newest first, then seen).
 * - startVideoId: moved to index 0, the rest follow the scope rule.
 * - is_missing videos are always excluded.
 * - is_hidden videos are excluded from every scope except 'hidden' (v2.1).
 */
export type BuildQueueOptions = {
  /** General scope only: drop already-seen videos from the queue. */
  hideWatched?: boolean;
};

export function buildQueue(
  videos: readonly QueueVideo[],
  scope: FeedScopeType,
  seed: number,
  startVideoId?: string | null,
  options?: BuildQueueOptions,
): string[] {
  const usable = videos.filter(
    (v) => !v.isMissing && (scope === 'hidden' ? v.isHidden : !v.isHidden),
  );

  let ordered: QueueVideo[];
  if (scope === 'liked') {
    ordered = usable
      .filter((v) => v.liked)
      .sort((a, b) => (b.likedAt ?? 0) - (a.likedAt ?? 0));
  } else if (scope === 'general') {
    const unseen = seededShuffle(
      usable.filter((v) => !v.isSeen),
      seed,
    );
    const seen = options?.hideWatched
      ? []
      : usable
          .filter((v) => v.isSeen)
          .sort((a, b) => (a.seenAt ?? Number.MAX_SAFE_INTEGER) - (b.seenAt ?? Number.MAX_SAFE_INTEGER));
    ordered = [...unseen, ...seen];
  } else {
    const unseen = usable
      .filter((v) => !v.isSeen)
      .sort((a, b) => b.fileCreatedAt - a.fileCreatedAt);
    const seen = usable
      .filter((v) => v.isSeen)
      .sort((a, b) => (a.seenAt ?? Number.MAX_SAFE_INTEGER) - (b.seenAt ?? Number.MAX_SAFE_INTEGER));
    ordered = [...unseen, ...seen];
  }

  let ids = ordered.map((v) => v.id);
  if (startVideoId && ids.includes(startVideoId)) {
    ids = [startVideoId, ...ids.filter((id) => id !== startVideoId)];
  }
  return ids;
}

/**
 * Insertion point for videos arriving from sync while the feed is open:
 * at activeIndex + 3, never before the current or the next item (plan 5.5).
 */
export function insertionIndex(queueLength: number, activeIndex: number): number {
  return Math.min(activeIndex + 3, queueLength);
}

/**
 * Insert new video ids into an open queue at the insertion index.
 * Returns a NEW array (the queue stays frozen for the session otherwise).
 */
export function insertIntoQueue(
  queue: readonly string[],
  newIds: readonly string[],
  activeIndex: number,
): string[] {
  if (newIds.length === 0) {
    return [...queue];
  }
  const filtered = newIds.filter((id) => !queue.includes(id));
  if (filtered.length === 0) {
    return [...queue];
  }
  const next = [...queue];
  next.splice(insertionIndex(queue.length, activeIndex), 0, ...filtered);
  return next;
}
