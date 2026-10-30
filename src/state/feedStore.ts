import { createContext, useContext } from 'react';
import { create, useStore } from 'zustand';
import type { VideoRow } from '../data/types';
import { buildQueue, insertIntoQueue, type FeedScopeType, type QueueVideo } from '../domain/feedOrder';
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
};

type FeedState = {
  scope: FeedScope | null;
  folderId: string | null;
  queue: string[];
  activeIndex: number;
  seed: number;
  startVideoId: string | null;
  /** Disabled while zoomed so panning never flips the video (plan 5.11). */
  scrollEnabled: boolean;

  openFeed: (params: OpenFeedParams) => void;
  setActiveIndex: (index: number) => void;
  setScrollEnabled: (enabled: boolean) => void;
  insertNewVideos: (videoIds: string[]) => void;
  rebuild: () => void;
  reset: () => void;
};

function toQueueVideo(v: VideoRow): QueueVideo {
  return {
    id: v.id,
    isMissing: v.is_missing === 1,
    isSeen: v.is_seen === 1,
    liked: v.liked === 1,
    likedAt: v.liked_at,
    seenAt: v.seen_at,
    fileCreatedAt: v.file_created_at,
  };
}

/** Videos matching the open scope (new arrivals from sync). */
function matchesScope(v: VideoRow, scope: FeedScope, folderId: string | null): boolean {
  if (v.is_missing === 1) {
    return false;
  }
  if (scope === 'general') {
    return true;
  }
  if (scope === 'liked') {
    return v.liked === 1;
  }
  return folderId != null && v.folder_id === folderId;
}

export function createFeedStore() {
  return create<FeedState>()((set, get) => ({
    scope: null,
    folderId: null,
    queue: [],
    activeIndex: 0,
    seed: 0,
    startVideoId: null,
    scrollEnabled: true,

    openFeed: ({ scope, folderId = null, startVideoId = null }) => {
      const videos = useLibraryStore.getState().videos;
      const queueVideos: QueueVideo[] = [];
      for (const v of videos.values()) {
        if (scope === 'general' || scope === 'liked' || v.folder_id === folderId) {
          queueVideos.push(toQueueVideo(v));
        }
      }
      const seed = Date.now();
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

    insertNewVideos: (videoIds) => {
      const { scope, folderId, queue, activeIndex } = get();
      if (!scope || videoIds.length === 0) {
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

    rebuild: () => {
      const { scope, folderId } = get();
      if (!scope) {
        return;
      }
      get().openFeed({ scope, folderId, startVideoId: null });
    },

    reset: () => {
      set({
        scope: null,
        folderId: null,
        queue: [],
        activeIndex: 0,
        seed: 0,
        startVideoId: null,
        scrollEnabled: true,
      });
    },
  }));
}

/** Selector hook for the screen-local feed store. */
export function useFeedStore<T>(selector: (state: FeedState) => T): T {
  return useStore(useFeedStoreInstance(), selector);
}
