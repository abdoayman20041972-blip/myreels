/**
 * Feed queue building (plan 5.5) — PURE logic.
 */

export type FeedScopeType = 'general' | 'folder' | 'liked' | 'hidden' | 'encrypted';

export type QueueVideo = {
  id: string;
  isMissing: boolean;
  /** v2.1: lives in the hidden folder (is_hidden = 1). */
  isHidden: boolean;
  isSeen: boolean;
  /** Stored as an encrypted .mrlv file (the automatic «المشفرة» folder). */
  isEncrypted?: boolean;
  liked: boolean;
  likedAt: number | null;
  seenAt: number | null;
  fileCreatedAt: number;
};

/**
 * Deterministic PRNG (mulberry32) for the seeded shuffle.
 */
function mulberry32(seed: number): () => number {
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
function seededShuffle<T>(items: T[], seed: number): T[] {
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
type BuildQueueOptions = {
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
  } else if (scope === 'encrypted') {
    ordered = usable
      .filter((v) => v.isEncrypted === true)
      .sort((a, b) => b.fileCreatedAt - a.fileCreatedAt);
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
 * v6.3 — EXPLICITLY ORDERED queues (search results / folder-grid snapshots) —
 * PURE logic.
 *
 * The user asked for two things the unseen-first scope rules above cannot
 * express:
 *  1. Tapping a SEARCH result plays the whole result list, in the exact
 *     order it was displayed (newest first), one video after another.
 *  2. Tapping cell #5 of a folder plays cell #4 before it and cell #6 after
 *     it — the feed mirrors the grid, not a re-sorted queue.
 *
 * filterOrderedIds keeps an explicit id list EXACTLY as given, dropping only
 * ids that no longer exist or became unplayable in the target scope (deleted
 * from the gallery while the launcher screen was open, hidden/unhidden
 * mid-session). No re-sorting, no unseen/seen split, no move-to-front: the
 * display order IS the playback order.
 */
export function filterOrderedIds(
  videos: ReadonlyMap<string, QueueVideo>,
  ids: readonly string[],
  scope: FeedScopeType,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) {
      continue; // a staged list must never play the same video twice
    }
    const v = videos.get(id);
    if (!v || v.isMissing) {
      continue;
    }
    if (scope === 'hidden' ? !v.isHidden : v.isHidden) {
      continue;
    }
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * v6.3 — the NATURAL start index for an ordered queue: the tapped video
 * keeps its own position (play #5 -> swipe down reaches #4, up reaches #6).
 * A missing/unknown start video falls back to the top instead of vanishing.
 */
export function orderedStartIndex(
  queue: readonly string[],
  startVideoId: string | null | undefined,
): number {
  if (!startVideoId) {
    return 0;
  }
  const index = queue.indexOf(startVideoId);
  return index === -1 ? 0 : index;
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
