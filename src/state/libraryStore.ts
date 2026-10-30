import { create } from 'zustand';
import { openDatabase } from '../data/db';
import { SETTINGS_KEYS, getSetting, setSetting } from '../data/settingsRepo';
import * as videosRepo from '../data/videosRepo';
import * as foldersRepo from '../data/foldersRepo';
import * as commentsRepo from '../data/commentsRepo';
import type { FolderRow, VideoRow } from '../data/types';
import { isSeen as domainIsSeen, stepWatch } from '../domain/seenRules';
import { isLibraryVisible } from '../domain/visibility';

/**
 * Library store — in-memory mirror of the DB (Map by id).
 * Every mutation is write-through: update DB, then update store (plan 3).
 */
export type FolderCounts = { total: number; unseen: number };

export const PSEUDO_ALL = 'all';
export const PSEUDO_LIKED = 'liked';

// Serializes addWatchTime calls: two flushes racing each other would both read
// the same watched_ms baseline and the later write would drop the earlier
// delta (read-modify-write without a queue).
let watchTimeQueue: Promise<void> = Promise.resolve();

type LibraryState = {
  hydrated: boolean;
  videos: Map<string, VideoRow>;
  folders: Map<string, FolderRow>;
  commentCounts: Record<string, number>;
  lastSyncAt: number | null;
  syncing: boolean;
  syncProgress: number | null;

  hydrate: () => Promise<void>;
  applySyncResult: (data: {
    videos: VideoRow[];
    folders: FolderRow[];
  }) => void;
  setSyncing: (syncing: boolean) => void;
  setSyncProgress: (found: number | null) => void;
  setLastSyncAt: (ts: number) => Promise<void>;

  addWatchTime: (videoId: string, deltaMs: number) => Promise<void>;
  toggleLike: (videoId: string) => Promise<void>;
  setPlaybackRate: (videoId: string, rate: number) => Promise<void>;
  markUnseen: (videoId: string) => Promise<void>;
  resetWatchHistory: () => Promise<void>;
  /** v2.1: move a video to/from the hidden folder (write-through). */
  setVideoHidden: (videoId: string, hidden: boolean) => Promise<void>;
  /** v2.2: files were deleted from the DEVICE — soft-miss the rows so the
   *  feeds/folders stop showing them while likes/comments survive. */
  markVideosMissing: (videoIds: string[]) => void;

  bumpCommentCount: (videoId: string, delta: number) => void;
};

function cloneMap<K, V>(map: Map<K, V>): Map<K, V> {
  return new Map(map);
}

/** Derived counts per folder (visible videos only — v2.1: hidden excluded). */
export function computeFolderCounts(videos: Map<string, VideoRow>): Record<string, FolderCounts> {
  const counts: Record<string, FolderCounts> = {};
  for (const v of videos.values()) {
    if (!isLibraryVisible(v)) {
      continue;
    }
    const entry = counts[v.folder_id] ?? { total: 0, unseen: 0 };
    entry.total += 1;
    if (v.is_seen === 0) {
      entry.unseen += 1;
    }
    counts[v.folder_id] = entry;
  }
  return counts;
}

/** Counts for the two pseudo folders (v2.1: hidden excluded). */
export function computePseudoCounts(videos: Map<string, VideoRow>): {
  all: FolderCounts;
  liked: FolderCounts;
} {
  let all = { total: 0, unseen: 0 };
  let liked = { total: 0, unseen: 0 };
  for (const v of videos.values()) {
    if (!isLibraryVisible(v)) {
      continue;
    }
    all.total += 1;
    if (v.is_seen === 0) {
      all.unseen += 1;
    }
    if (v.liked === 1) {
      liked.total += 1;
      if (v.is_seen === 0) {
        liked.unseen += 1;
      }
    }
  }
  return { all, liked };
}

/** v2.1: count of videos currently in the hidden folder. */
export function computeHiddenCount(videos: Map<string, VideoRow>): number {
  let total = 0;
  for (const v of videos.values()) {
    if (v.is_missing === 0 && v.is_hidden === 1) {
      total += 1;
    }
  }
  return total;
}

/**
 * Home-tab badge label (Phase 3): the count of unseen, non-missing videos —
 * the same pool the general feed draws from. Returns undefined when there is
 * nothing to announce (no badge shown) and caps at "99+" so huge libraries
 * do not render a badge wider than the tab itself. Independent of the
 * hide-watched setting on purpose: the badge informs, the filter filters.
 */
export function unseenBadgeLabel(videos: Map<string, VideoRow>): string | undefined {
  let unseen = 0;
  for (const v of videos.values()) {
    if (isLibraryVisible(v) && v.is_seen === 0) {
      unseen += 1;
      if (unseen > 99) {
        return '99+';
      }
    }
  }
  return unseen > 0 ? String(unseen) : undefined;
}

export const useLibraryStore = create<LibraryState>()((set, get) => ({
  hydrated: false,
  videos: new Map(),
  folders: new Map(),
  commentCounts: {},
  lastSyncAt: null,
  syncing: false,
  syncProgress: null,

  hydrate: async () => {
    const db = await openDatabase();
    const [videos, folders, counts, lastSyncRaw] = await Promise.all([
      videosRepo.getAllVideos(db),
      foldersRepo.getAllFolders(db),
      commentsRepo.countsByVideo(db),
      getSetting(db, SETTINGS_KEYS.lastSyncAt),
    ]);
    const videoMap = new Map(videos.map((v) => [v.id, v]));
    set({
      hydrated: true,
      videos: videoMap,
      folders: new Map(folders.map((f) => [f.id, f])),
      commentCounts: counts,
      lastSyncAt: lastSyncRaw ? Number(lastSyncRaw) || null : null,
    });
  },

  applySyncResult: ({ videos: freshVideos, folders: freshFolders }) => {
    // Full replace (the DB is the source of truth): a merge would keep rows
    // whose id changed (relink) or that vanished from the DB forever.
    set({
      videos: new Map(freshVideos.map((v) => [v.id, v])),
      folders: new Map(freshFolders.map((f) => [f.id, f])),
    });
  },

  setSyncing: (syncing) => set({ syncing }),

  setSyncProgress: (found) => set({ syncProgress: found }),

  setLastSyncAt: async (ts) => {
    set({ lastSyncAt: ts });
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.lastSyncAt, String(ts));
  },

  addWatchTime: (videoId, deltaMs) => {
    // Serialize: each step must read the watched_ms written by the previous one.
    const run = async (): Promise<void> => {
      const current = get().videos.get(videoId);
      if (!current) {
        return;
      }
      const step = stepWatch(
        current.watched_ms,
        deltaMs,
        current.duration_ms,
        current.is_seen === 1,
      );
      const newSeen: 0 | 1 =
        current.is_seen === 1 || domainIsSeen(step.watchedMs, current.duration_ms) ? 1 : 0;

      const db = await openDatabase();
      await videosRepo.setWatchProgress(db, videoId, step.watchedMs, newSeen === 1);

      const next = cloneMap(get().videos);
      const updated: VideoRow = {
        ...current,
        watched_ms: step.watchedMs,
        is_seen: newSeen,
        seen_at: newSeen === 1 ? (current.seen_at ?? Date.now()) : current.seen_at,
      };
      next.set(videoId, updated);
      set({ videos: next });
    };
    watchTimeQueue = watchTimeQueue.then(run, run);
    return watchTimeQueue;
  },

  toggleLike: async (videoId) => {
    const current = get().videos.get(videoId);
    if (!current) {
      return;
    }
    const liked: 0 | 1 = current.liked === 1 ? 0 : 1;
    const likedAt = liked === 1 ? Date.now() : null;
    const db = await openDatabase();
    await videosRepo.setLiked(db, videoId, liked === 1, likedAt);
    const next = cloneMap(get().videos);
    next.set(videoId, { ...current, liked, liked_at: likedAt });
    set({ videos: next });
  },

  setPlaybackRate: async (videoId, rate) => {
    const current = get().videos.get(videoId);
    if (!current) {
      return;
    }
    const db = await openDatabase();
    await videosRepo.setPlaybackRate(db, videoId, rate);
    const next = cloneMap(get().videos);
    // An explicit pick marks the video as customized (follows its own rate).
    next.set(videoId, { ...current, playback_rate: rate, playback_rate_custom: 1 });
    set({ videos: next });
  },

  markUnseen: async (videoId) => {
    const current = get().videos.get(videoId);
    if (!current) {
      return;
    }
    const db = await openDatabase();
    await videosRepo.markUnseen(db, videoId);
    const next = cloneMap(get().videos);
    next.set(videoId, { ...current, is_seen: 0, watched_ms: 0, seen_at: null });
    set({ videos: next });
  },

  setVideoHidden: async (videoId, hidden) => {
    const current = get().videos.get(videoId);
    if (!current || current.is_hidden === (hidden ? 1 : 0)) {
      return;
    }
    const db = await openDatabase();
    await videosRepo.setHidden(db, videoId, hidden);
    const next = cloneMap(get().videos);
    next.set(videoId, { ...current, is_hidden: hidden ? 1 : 0 });
    set({ videos: next });
  },

  markVideosMissing: (videoIds) => {
    if (videoIds.length === 0) {
      return;
    }
    const ids = new Set(videoIds);
    const next = cloneMap(get().videos);
    for (const [id, v] of next) {
      if (ids.has(id) && v.is_missing === 0) {
        next.set(id, { ...v, is_missing: 1 });
      }
    }
    set({ videos: next });
  },

  resetWatchHistory: async () => {
    const db = await openDatabase();
    await videosRepo.resetWatchHistory(db);
    const next = cloneMap(get().videos);
    for (const [id, v] of next) {
      next.set(id, { ...v, is_seen: 0, watched_ms: 0, seen_at: null });
    }
    set({ videos: next });
  },

  bumpCommentCount: (videoId, delta) => {
    const counts = { ...get().commentCounts };
    const nextValue = (counts[videoId] ?? 0) + delta;
    if (nextValue <= 0) {
      delete counts[videoId];
    } else {
      counts[videoId] = nextValue;
    }
    set({ commentCounts: counts });
  },
}));

export const libraryStore = {
  getState: useLibraryStore.getState,
  setState: useLibraryStore.setState,
};
