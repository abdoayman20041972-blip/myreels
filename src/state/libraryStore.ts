import { create } from 'zustand';
import * as MediaLibrary from 'expo-media-library/legacy';
import { openDatabase } from '../data/db';
import { SETTINGS_KEYS, getSetting, setSetting } from '../data/settingsRepo';
import * as videosRepo from '../data/videosRepo';
import * as foldersRepo from '../data/foldersRepo';
import * as commentsRepo from '../data/commentsRepo';
import type { FolderRow, VideoRow, VideoScanInput } from '../data/types';
import { isSeen as domainIsSeen, stepWatch } from '../domain/seenRules';
import { isLibraryVisible } from '../domain/visibility';
import {
  DOWNLOADS_DISPLAY_NAME,
  DOWNLOADS_FOLDER_ID,
  UNSORTED_DISPLAY_NAME,
  UNSORTED_FOLDER_ID,
  mapAlbumTitleToDisplayName,
} from '../domain/folderMapping';
import * as privateStore from '../services/privateStore';
import { hasVideoPermission } from '../services/permissions';
import { appendErrorLog } from '../ui/errorLog';

/**
 * Library store — in-memory mirror of the DB (Map by id).
 * Every mutation is write-through: update DB, then update store (plan 3).
 */
export type FolderCounts = { total: number; unseen: number };

export const PSEUDO_ALL = 'all';
export const PSEUDO_LIKED = 'liked';

/** Outcome of a hide/unhide/export move (v2.4 — these are FILE moves now). */
export type PrivateMoveOutcome = 'ok' | 'no-op' | 'denied' | 'no-permission' | 'error';

/** Input for a finished link download being added to the library. */
export type DownloadedVideoInput = {
  uri: string;
  filename: string;
  durationMs: number;
  width: number | null;
  height: number | null;
};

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
  /** v2.4: REAL hide/unhide — the file physically moves between the phone
   *  gallery and the app-private vault (see services/privateStore.ts). */
  setVideoHidden: (videoId: string, hidden: boolean) => Promise<PrivateMoveOutcome>;
  /** v2.4: move a private (non-hidden) download back into the phone gallery. */
  movePrivateToGallery: (videoId: string) => Promise<PrivateMoveOutcome>;
  /** v2.4: register a finished link download in the private downloads folder. */
  addDownloadedVideo: (input: DownloadedVideoInput) => Promise<VideoRow | null>;
  /** v2.4: one-shot duration back-fill for rows created without metadata. */
  backfillDuration: (videoId: string, durationMs: number) => Promise<void>;
  /** v2.2: files were deleted from the DEVICE — soft-miss the rows so the
   *  feeds/folders stop showing them while likes/comments survive. */
  markVideosMissing: (videoIds: string[]) => void;

  bumpCommentCount: (videoId: string, delta: number) => void;
};

function cloneMap<K, V>(map: Map<K, V>): Map<K, V> {
  return new Map(map);
}

function logMoveFailure(where: string, error: unknown): void {
  const err = error instanceof Error ? error : new Error(String(error));
  appendErrorLog({
    message: `[libraryStore] ${where}: ${err.message}`,
    stack: err.stack,
    at: Date.now(),
  });
}

/**
 * v2.4 — exports a private file back into the phone gallery (used by BOTH
 * un-hiding a vault video and "save to gallery" for a download).
 *
 * The new MediaStore asset gets a NEW id, so the row is relinked: user state
 * (likes/comments/watch) moves to the new id, the vault file is deleted only
 * after everything else succeeded. The album the asset landed in decides the
 * folder; when it cannot be resolved the row waits in 'unsorted' and the next
 * gallery sync corrects it.
 */
async function privateToGallery(row: VideoRow): Promise<PrivateMoveOutcome> {
  const { getState, setState } = libraryStore;
  if (!(await hasVideoPermission())) {
    return 'no-permission';
  }
  let asset: MediaLibrary.Asset & { albumId?: string };
  try {
    asset = await privateStore.exportPrivateToGallery(row.uri);
  } catch (error) {
    logMoveFailure('export-to-gallery', error);
    return 'error';
  }

  let folderId = UNSORTED_FOLDER_ID;
  const folderInputs: foldersRepo.FolderInput[] = [
    {
      id: UNSORTED_FOLDER_ID,
      album_title: 'Unsorted',
      display_name: UNSORTED_DISPLAY_NAME,
      created_at: Date.now(),
    },
  ];
  if (asset.albumId) {
    try {
      const albums = await MediaLibrary.getAlbumsAsync({ includeSmartAlbums: false });
      const album = albums.find((a) => a.id === asset.albumId);
      if (album) {
        folderId = album.id;
        folderInputs.push({
          id: album.id,
          album_title: album.title,
          display_name: mapAlbumTitleToDisplayName(album.title),
          created_at: Date.now(),
        });
      }
    } catch {
      /* keep unsorted — the next sync reassigns the real folder */
    }
  }

  const scan: VideoScanInput = {
    id: asset.id,
    uri: asset.uri,
    filename: row.filename, // relink semantics: the display name survives
    folder_id: folderId,
    duration_ms: asset.duration > 0 ? Math.round(asset.duration * 1000) : row.duration_ms,
    width: asset.width > 0 ? asset.width : row.width,
    height: asset.height > 0 ? asset.height : row.height,
    file_created_at:
      asset.creationTime > 0 ? Math.round(asset.creationTime * 1000) : row.file_created_at,
    file_modified_at:
      asset.modificationTime != null && asset.modificationTime > 0
        ? Math.round(asset.modificationTime * 1000)
        : null,
  };

  const db = await openDatabase();
  // FK: the target folder row must exist before the relinked row references it.
  await foldersRepo.upsertFolders(db, folderInputs);
  await videosRepo.relinkToGallery(db, row.id, scan);

  const newRow: VideoRow = {
    ...row,
    id: asset.id,
    uri: asset.uri,
    folder_id: folderId,
    duration_ms: scan.duration_ms,
    width: scan.width,
    height: scan.height,
    file_modified_at: scan.file_modified_at,
    storage: 'gallery',
    is_hidden: 0,
    is_missing: 0,
  };
  const videos = cloneMap(getState().videos);
  videos.delete(row.id);
  videos.set(newRow.id, newRow);
  const commentCounts = { ...getState().commentCounts };
  const count = commentCounts[row.id];
  if (count != null) {
    commentCounts[newRow.id] = count;
    delete commentCounts[row.id];
  }
  const folders = cloneMap(getState().folders);
  for (const f of folderInputs) {
    folders.set(f.id, { ...f });
  }
  setState({ videos, commentCounts, folders });
  privateStore.deletePrivateFile(row.uri);
  return 'ok';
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
      return 'no-op';
    }

    if (!hidden) {
      // Legacy row (hidden before v2.4, vault migration not run yet): the file
      // is still a gallery asset, so a plain flag flip is all un-hiding needs.
      if (current.storage === 'gallery') {
        const db = await openDatabase();
        await videosRepo.setHidden(db, videoId, false);
        const next = cloneMap(get().videos);
        next.set(videoId, { ...current, is_hidden: 0 });
        set({ videos: next });
        return 'ok';
      }
      return await privateToGallery(current);
    }

    // ---- HIDE ----
    if (current.storage === 'private') {
      // Download -> vault: a pure in-sandbox move, no system dialog involved.
      try {
        const moved = await privateStore.moveWithinPrivate(
          current.uri,
          current.filename,
          'vault',
        );
        const db = await openDatabase();
        await videosRepo.convertToPrivate(db, videoId, {
          uri: moved.uri,
          filename: moved.filename,
          hidden: true,
        });
        const next = cloneMap(get().videos);
        next.set(videoId, {
          ...current,
          uri: moved.uri,
          filename: moved.filename,
          storage: 'private',
          is_hidden: 1,
        });
        set({ videos: next });
        return 'ok';
      } catch (error) {
        logMoveFailure('hide(private)', error);
        return 'error';
      }
    }

    // Gallery -> vault. COPY first (nothing is lost if any step fails), flip
    // the row, and only then delete the gallery original — a denied system
    // dialog rolls the whole thing back untouched.
    let copy: { uri: string; filename: string };
    try {
      copy = await privateStore.copyGalleryFileToVault(videoId, current.filename);
    } catch {
      return 'error'; // already logged inside privateStore
    }
    const db = await openDatabase();
    await videosRepo.convertToPrivate(db, videoId, {
      uri: copy.uri,
      filename: copy.filename,
      hidden: true,
    });
    {
      const next = cloneMap(get().videos);
      next.set(videoId, {
        ...current,
        uri: copy.uri,
        filename: copy.filename,
        storage: 'private',
        is_hidden: 1,
      });
      set({ videos: next });
    }
    try {
      await privateStore.deleteFromGallery([videoId]);
    } catch {
      // System dialog denied/cancelled — restore everything, change nothing.
      await videosRepo.revertToGallery(db, videoId, {
        uri: current.uri,
        filename: current.filename,
      });
      const next = cloneMap(get().videos);
      next.set(videoId, current);
      set({ videos: next });
      privateStore.deletePrivateFile(copy.uri);
      return 'denied';
    }
    return 'ok';
  },

  movePrivateToGallery: async (videoId) => {
    const current = get().videos.get(videoId);
    if (!current || current.storage !== 'private' || current.is_hidden === 1) {
      return 'no-op';
    }
    return await privateToGallery(current);
  },

  addDownloadedVideo: async (input) => {
    const db = await openDatabase();
    const now = Date.now();
    const id = `dl_${now}_${Math.random().toString(36).slice(2, 8)}`;
    const folder: FolderRow = {
      id: DOWNLOADS_FOLDER_ID,
      album_title: 'Downloads',
      display_name: DOWNLOADS_DISPLAY_NAME,
      created_at: now,
    };
    // FK: the folder row must exist before the video row references it.
    await foldersRepo.upsertFolders(db, [folder]);
    await videosRepo.insertPrivateVideo(db, {
      id,
      uri: input.uri,
      filename: input.filename,
      folder_id: DOWNLOADS_FOLDER_ID,
      duration_ms: input.durationMs,
      width: input.width,
      height: input.height,
      file_created_at: now,
      file_modified_at: now,
    });
    const row: VideoRow = {
      id,
      uri: input.uri,
      filename: input.filename,
      folder_id: DOWNLOADS_FOLDER_ID,
      storage: 'private',
      duration_ms: input.durationMs,
      width: input.width,
      height: input.height,
      file_created_at: now,
      file_modified_at: now,
      added_to_library_at: now,
      is_missing: 0,
      is_hidden: 0,
      watched_ms: 0,
      is_seen: 0,
      seen_at: null,
      liked: 0,
      liked_at: null,
      playback_rate: 1,
      playback_rate_custom: 0,
      category: null,
    };
    const nextVideos = cloneMap(get().videos);
    nextVideos.set(id, row);
    const nextFolders = cloneMap(get().folders);
    nextFolders.set(DOWNLOADS_FOLDER_ID, folder);
    // In-memory lastSyncAt bump (NOT persisted): the open feeds diff on this
    // timestamp to insert new arrivals, and a finished download must appear
    // in the mounted home feed without waiting for a gallery rescan.
    set({ videos: nextVideos, folders: nextFolders, lastSyncAt: Date.now() });
    return row;
  },

  backfillDuration: async (videoId, durationMs) => {
    const current = get().videos.get(videoId);
    if (!current || current.duration_ms > 0 || durationMs <= 0) {
      return;
    }
    const db = await openDatabase();
    await videosRepo.backfillDuration(db, videoId, durationMs);
    const next = cloneMap(get().videos);
    next.set(videoId, { ...current, duration_ms: durationMs });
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
