import { createContext, useContext } from 'react';
import { create, useStore } from 'zustand';
import type { VideoRow } from '../data/types';
import {
  buildQueue,
  filterOrderedIds,
  insertIntoQueue,
  orderedStartIndex,
  type FeedScopeType,
  type QueueVideo,
} from '../domain/feedOrder';
import { useLibraryStore } from './libraryStore';
import { useSettingsStore } from './settingsStore';

/**
 * Feed store — the queue is an array of video IDS frozen when a feed opens
 * (plan 3/5.5). Videos becoming seen do not reorder or disappear mid-session.
 *
 * The store is PER FEED SCREEN INSTANCE (created by createFeedStore). A single
 * module-level store cannot work: the home-tab feed stays mounted while a
 * scoped feed (/feed/[scope]) is pushed on top of it, so a shared store would
 * (a) let the scoped feed overwrite the home tab's queue and (b) reset the
 * queue to empty when the scoped feed unmounts, permanently breaking the home
 * tab until app restart.
 */
export type FeedScope = FeedScopeType;

export type FeedStore = ReturnType<typeof createFeedStore>;

export const FeedStoreContext = createContext<FeedStore | null>(null);

/** Throws only on a programming error (FeedScreen always provides the store). */
export function useFeedStoreInstance(): FeedStore {
  const store = useContext(FeedStoreContext);
  if (!store) {
    throw new Error('FeedStoreContext is missing — render FeedScreen first.');
  }
  return store;
}

type OpenFeedParams = {
  scope: FeedScope;
  folderId?: string | null;
  startVideoId?: string | null;
  /** v6.3 — explicit ordered queue (search results / folder grid snapshot).
   *  When non-empty the queue is EXACTLY these ids in this order; the scope
   *  rules below only decide the fallback and which rows stay playable. */
  orderedIds?: readonly string[] | null;
};

type FeedState = {
  scope: FeedScope | null;
  folderId: string | null;
  queue: string[];
  activeIndex: number;
  seed: number;
  startVideoId: string | null;
  /** v6.3 — the explicit ordered snapshot this queue was built from (search
   *  results / folder grid), or null for a scope-built queue. Kept in state
   *  so rebuild() can re-filter the SAME list after a rescan instead of
   *  silently switching the user back to the whole folder. */
  orderedIds: string[] | null;
  /** Disabled while zoomed so panning never flips the video (plan 5.11). */
  scrollEnabled: boolean;
  /** v3.1 — is THIS screen currently focused? The home-tab feed stays
   *  mounted behind the Folders/Settings tabs, so its players must never
   *  (re)start while another tab is on top — changing the default speed or
   *  rebuilding the queue from Settings used to restart hidden audio. */
  screenFocused: boolean;

  openFeed: (params: OpenFeedParams) => void;
  setActiveIndex: (index: number) => void;
  setScrollEnabled: (enabled: boolean) => void;
  /** v3.1 — mirrors this screen's focus state (see screenFocused). */
  setScreenFocused: (focused: boolean) => void;
  insertNewVideos: (videoIds: string[]) => void;
  /** v2.1: drop a video from the open queue (moved to/from the hidden folder). */
  removeFromQueue: (videoId: string) => void;
  rebuild: () => void;
  reset: () => void;
};

function toQueueVideo(v: VideoRow): QueueVideo {
  return {
    id: v.id,
    isMissing: v.is_missing === 1,
    isHidden: v.is_hidden === 1,
    isSeen: v.is_seen === 1,
    isEncrypted: v.is_encrypted === 1,
    liked: v.liked === 1,
    likedAt: v.liked_at,
    seenAt: v.seen_at,
    fileCreatedAt: v.file_created_at,
  };
}

/** v6.3 — the library as the ordered-queue filter sees it (QueueVideo map). */
function queueVideoMap(): Map<string, QueueVideo> {
  const out = new Map<string, QueueVideo>();
  for (const v of useLibraryStore.getState().videos.values()) {
    out.set(v.id, toQueueVideo(v));
  }
  return out;
}

/** Videos matching the open scope (new arrivals from sync). v2.1: hidden
 *  videos only enter the 'hidden' feed; every other scope excludes them. */
function matchesScope(v: VideoRow, scope: FeedScope, folderId: string | null): boolean {
  if (v.is_missing === 1) {
    return false;
  }
  if (scope === 'hidden') {
    return v.is_hidden === 1;
  }
  if (v.is_hidden === 1) {
    return false;
  }
  if (scope === 'general') {
    return true;
  }
  if (scope === 'liked') {
    return v.liked === 1;
  }
  if (scope === 'encrypted') {
    return v.is_encrypted === 1;
  }
  return folderId != null && v.folder_id === folderId;
}

/**
 * 8.2.0 — the general feed's shuffle seed is stable for the whole app session
 * instead of being re-drawn on every open. Two reasons: the README has always
 * promised «ترتيب عشوائي ثابت» (a FIXED random order) and a per-open seed
 * reshuffled the feed every time he opened it; and with a fresh seed each open
 * there was no such thing as "the video the feed will open first", which is
 * exactly what the pre-unlock warm-up needs to know.
 */
export const FEED_SESSION_SEED = Date.now();

/**
 * The id the GENERAL feed will open first, computed exactly the way openFeed
 * does it (same scope filter, same seed, same hideWatched rule). The pre-unlock
 * warm-up uses this instead of guessing at «أكمل المشاهدة».
 */
export function generalQueueHeadId(): string | null {
  const videos = useLibraryStore.getState().videos;
  const queueVideos: QueueVideo[] = [];
  for (const v of videos.values()) {
    if (matchesScope(v, 'general', null)) {
      queueVideos.push(toQueueVideo(v));
    }
  }
  const queue = buildQueue(queueVideos, 'general', FEED_SESSION_SEED, null, {
    hideWatched: useSettingsStore.getState().hideWatched,
  });
  return queue[0] ?? null;
}

export function createFeedStore() {
  return create<FeedState>()((set, get) => ({
    scope: null,
    folderId: null,
    queue: [],
    activeIndex: 0,
    seed: 0,
    startVideoId: null,
    orderedIds: null,
    scrollEnabled: true,
    // Optimistic default: the screen that owns this store is focused when it
    // mounts (the focus effect confirms/clears it right away). Children mount
    // BEFORE the parent's focus effect runs, so starting at `false` would
    // miss the first activation.
    screenFocused: true,

    openFeed: ({ scope, folderId = null, startVideoId = null, orderedIds = null }) => {
      const seed = FEED_SESSION_SEED;
      if (orderedIds && orderedIds.length > 0) {
        // v6.3 — EXPLICIT ORDER: the display list IS the playback order.
        // Keep it exactly (drop only gone/unplayable rows) and let the tapped
        // video keep its natural position: play #5 -> #4 before, #6 after.
        const queue = filterOrderedIds(queueVideoMap(), orderedIds, scope);
        if (queue.length > 0) {
          set({
            scope,
            folderId,
            queue,
            seed,
            startVideoId,
            orderedIds: [...orderedIds],
            activeIndex: orderedStartIndex(queue, startVideoId),
            scrollEnabled: true,
          });
          return;
        }
        // Everything in the snapshot vanished (mass delete?): fall through
        // to the scope rules rather than showing an empty feed.
      }
      const videos = useLibraryStore.getState().videos;
      const queueVideos: QueueVideo[] = [];
      for (const v of videos.values()) {
        if (matchesScope(v, scope, folderId)) {
          queueVideos.push(toQueueVideo(v));
        }
      }
      const queue = buildQueue(queueVideos, scope, seed, startVideoId, {
        hideWatched: useSettingsStore.getState().hideWatched,
      });
      const startIndex = startVideoId ? Math.max(0, queue.indexOf(startVideoId)) : 0;
      set({
        scope,
        folderId,
        queue,
        seed,
        startVideoId,
        orderedIds: null,
        activeIndex: startIndex,
        scrollEnabled: true,
      });
    },

    setActiveIndex: (index) => {
      const { queue } = get();
      const clamped = Math.max(0, Math.min(index, Math.max(0, queue.length - 1)));
      set({ activeIndex: clamped });
    },

    setScrollEnabled: (enabled) => {
      if (get().scrollEnabled !== enabled) {
        set({ scrollEnabled: enabled });
      }
    },

    setScreenFocused: (focused) => {
      if (get().screenFocused !== focused) {
        set({ screenFocused: focused });
      }
    },

    insertNewVideos: (videoIds) => {
      const { scope, folderId, queue, activeIndex, orderedIds } = get();
      if (!scope || videoIds.length === 0) {
        return;
      }
      // v6.3 — an explicitly ordered queue (search results / grid snapshot)
      // is a FROZEN list: new arrivals must not jump into the middle of it.
      if (orderedIds) {
        return;
      }
      const videos = useLibraryStore.getState().videos;
      const matching: string[] = [];
      for (const id of videoIds) {
        const v = videos.get(id);
        if (v && matchesScope(v, scope, folderId)) {
          matching.push(id);
        }
      }
      if (matching.length === 0) {
        return;
      }
      const next = insertIntoQueue(queue, matching, activeIndex);
      set({ queue: next });
    },

    removeFromQueue: (videoId) => {
      const { queue, activeIndex } = get();
      const index = queue.indexOf(videoId);
      if (index === -1) {
        return;
      }
      const next = queue.filter((id) => id !== videoId);
      let nextActive = activeIndex;
      if (index < activeIndex) {
        // A later video slid into this slot's place: shift back so the SAME
        // video stays active.
        nextActive = activeIndex - 1;
      } else if (index === activeIndex) {
        // The active video itself was removed: land on the next one (which
        // now occupies this index), clamped to the end of the queue.
        nextActive = Math.min(activeIndex, Math.max(0, next.length - 1));
      }
      set({ queue: next, activeIndex: nextActive });
    },

    rebuild: () => {
      const { scope, folderId, orderedIds } = get();
      if (!scope) {
        return;
      }
      // v6.3 — rebuild keeps the SAME ordered snapshot (re-filtered against
      // the current library) when one is active; only scope-built queues
      // fall back to the scope rules.
      get().openFeed({ scope, folderId, startVideoId: null, orderedIds });
    },

    reset: () => {
      set({
        scope: null,
        folderId: null,
        queue: [],
        activeIndex: 0,
        seed: 0,
        startVideoId: null,
        orderedIds: null,
        scrollEnabled: true,
        screenFocused: true,
      });
    },
  }));
}

/** Selector hook for the screen-local feed store. */
export function useFeedStore<T>(selector: (state: FeedState) => T): T {
  return useStore(useFeedStoreInstance(), selector);
}
