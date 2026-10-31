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
  PRIVATE_DISPLAY_NAME,
  PRIVATE_FOLDER_ID,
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

/** v2.5 — outcome of a BULK move into a private area. */
export type BulkMoveOutcome = {
  /** rows that ended up in the target state */
  moved: number;
  /** the (single) system delete dialog was denied — the gallery part rolled back */
  denied: boolean;
  /** per-file copy/move failures */
  failed: number;
  /** rows already in the target state */
  noOp: number;
  /** media permission missing before the gallery part could run */
  noPermission: boolean;
};

/** v2.5 — outcome of a bulk restore to the phone gallery (unhide / private folder). */
export type BulkRestoreOutcome = {
  ok: number;
  failed: number;
  noPermission: boolean;
};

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
  /** v2.5: move a video into "الفيديوهات الخاصة" (app-only storage that KEEPS
   *  showing in the reels feed). Out of the folder = movePrivateToGallery. */
  setVideoPrivate: (videoId: string) => Promise<PrivateMoveOutcome>;
  /** v2.5: bulk hide (gallery originals removed with ONE system dialog). */
  hideVideosBulk: (videoIds: string[]) => Promise<BulkMoveOutcome>;
  /** v2.5: bulk move into the private folder (ONE system dialog for originals). */
  moveVideosToPrivateBulk: (videoIds: string[]) => Promise<BulkMoveOutcome>;
  /** v2.5: bulk restore to the phone gallery — un-hides vault rows, returns
   *  private-folder rows, flips legacy hidden flags. */
  restoreToLibraryBulk: (videoIds: string[]) => Promise<BulkRestoreOutcome>;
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

/** Is this row already sitting in the given private area? (pure helper) */
function isInPrivateArea(v: VideoRow, area: 'vault' | 'private'): boolean {
  if (v.storage !== 'private') {
    return false;
  }
  if (area === 'vault') {
    return v.is_hidden === 1;
  }
  return v.is_hidden === 0 && v.folder_id === PRIVATE_FOLDER_ID;
}

/** Maps a bulk outcome onto the single-video outcome vocabulary. */
function bulkToSingleOutcome(o: BulkMoveOutcome): PrivateMoveOutcome {
  if (o.moved > 0) {
    return 'ok';
  }
  if (o.denied) {
    return 'denied';
  }
  if (o.noPermission) {
    return 'no-permission';
  }
  if (o.failed > 0) {
    return 'error';
  }
  return 'no-op';
}

/**
 * v2.5 — the ONE engine behind every move into a private area (single or
 * bulk, hide or private-folder). BULK-SAFE by construction:
 *
 * 1. Sandbox-internal moves (downloads/vault/private -> target) are instant
 *    renames — no dialog — and commit one by one.
 * 2. GALLERY rows are COPIED one by one first (a failed copy skips that row
 *    and loses nothing), each row is flipped to private, and only THEN are the
 *    gallery originals removed with a SINGLE deleteAssetsAsync call — ONE
 *    system confirm dialog for the whole batch (Android 13+). A denial rolls
 *    the gallery part completely back; the already-committed sandbox moves
 *    stay moved.
 *
 * The in-memory store is published ONCE at the end, so callers never observe
 * a half-updated Map.
 */
async function moveVideosToArea(
  videoIds: readonly string[],
  area: 'vault' | 'private',
): Promise<BulkMoveOutcome> {
  const { getState, setState } = libraryStore;
  const hidden = area === 'vault';
  const targetFolderId = area === 'private' ? PRIVATE_FOLDER_ID : undefined;
  const result: BulkMoveOutcome = {
    moved: 0,
    denied: false,
    failed: 0,
    noOp: 0,
    noPermission: false,
  };

  const rows: VideoRow[] = [];
  for (const id of videoIds) {
    const v = getState().videos.get(id);
    if (v && v.is_missing === 0) {
      rows.push(v);
    }
  }
  if (rows.length === 0) {
    return result;
  }

  const db = await openDatabase();

  // The target folder row must exist (FK) before any row points at it.
  if (targetFolderId) {
    const folder: FolderRow = {
      id: PRIVATE_FOLDER_ID,
      album_title: 'Private',
      display_name: PRIVATE_DISPLAY_NAME,
      created_at: Date.now(),
    };
    await foldersRepo.upsertFolders(db, [folder]);
    const folders = cloneMap(getState().folders);
    folders.set(PRIVATE_FOLDER_ID, folder);
    setState({ folders });
  }

  const pendingUpdates = new Map<string, VideoRow>();
  const galleryCopies: {
    id: string;
    original: VideoRow;
    copy: { uri: string; filename: string };
  }[] = [];
  let galleryCount = 0;

  for (const row of rows) {
    if (isInPrivateArea(row, area)) {
      result.noOp += 1;
      continue;
    }
    if (row.storage === 'private') {
      // In-sandbox move: instant rename, no system dialog, commits now.
      try {
        const moved = await privateStore.moveWithinPrivate(row.uri, row.filename, area);
        await videosRepo.convertToPrivate(db, row.id, {
          uri: moved.uri,
          filename: moved.filename,
          hidden,
          folderId: targetFolderId,
        });
        pendingUpdates.set(row.id, {
          ...row,
          uri: moved.uri,
          filename: moved.filename,
          storage: 'private',
          is_hidden: hidden ? 1 : 0,
          folder_id: targetFolderId ?? row.folder_id,
        });
        result.moved += 1;
      } catch (error) {
        logMoveFailure(`move-to-${area}(sandbox)`, error);
        result.failed += 1;
      }
      continue;
    }
    // Gallery row: copy now, delete the original after the whole batch.
    galleryCount += 1;
    try {
      const copy = await privateStore.copyGalleryFileToPrivate(row.id, row.filename, area);
      await videosRepo.convertToPrivate(db, row.id, {
        uri: copy.uri,
        filename: copy.filename,
        hidden,
        folderId: targetFolderId,
      });
      galleryCopies.push({ id: row.id, original: row, copy });
      pendingUpdates.set(row.id, {
        ...row,
        uri: copy.uri,
        filename: copy.filename,
        storage: 'private',
        is_hidden: hidden ? 1 : 0,
        folder_id: targetFolderId ?? row.folder_id,
      });
    } catch {
      // already logged inside privateStore — the row stays a gallery row
      result.failed += 1;
    }
  }

  if (galleryCopies.length > 0) {
    if (!(await hasVideoPermission())) {
      // No permission: roll the gallery part back, keep the sandbox moves.
      result.noPermission = true;
      result.failed += galleryCopies.length;
      for (const g of galleryCopies) {
        await videosRepo.revertToGallery(db, g.id, {
          uri: g.original.uri,
          filename: g.original.filename,
          isHidden: g.original.is_hidden === 1,
          folderId: g.original.folder_id,
        });
        privateStore.deletePrivateFile(g.copy.uri);
        pendingUpdates.delete(g.id);
      }
    } else {
      try {
        // ONE call = ONE system dialog for the entire batch.
        await privateStore.deleteFromGallery(galleryCopies.map((g) => g.id));
        result.moved += galleryCopies.length;
      } catch {
        // Dialog denied/cancelled — roll the gallery part back untouched.
        result.denied = true;
        for (const g of galleryCopies) {
          await videosRepo.revertToGallery(db, g.id, {
            uri: g.original.uri,
            filename: g.original.filename,
            isHidden: g.original.is_hidden === 1,
            folderId: g.original.folder_id,
          });
          privateStore.deletePrivateFile(g.copy.uri);
          pendingUpdates.delete(g.id);
        }
      }
    }
  }
  void galleryCount; // (documentation only — galleryCopies drives the flow)

  if (pendingUpdates.size > 0) {
    const videos = cloneMap(getState().videos);
    for (const [id, v] of pendingUpdates) {
      videos.set(id, v);
    }
    setState({ videos });
  }
  return result;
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

    // ---- HIDE (single) — delegated to the shared bulk engine: same safety
    // (copy first, ONE system dialog, rollback on denial). ----
    const bulk = await moveVideosToArea([videoId], 'vault');
    return bulkToSingleOutcome(bulk);
  },

  setVideoPrivate: async (videoId) => {
    const current = get().videos.get(videoId);
    if (!current || isInPrivateArea(current, 'private')) {
      return 'no-op';
    }
    const bulk = await moveVideosToArea([videoId], 'private');
    return bulkToSingleOutcome(bulk);
  },

  hideVideosBulk: async (videoIds) => moveVideosToArea(videoIds, 'vault'),

  moveVideosToPrivateBulk: async (videoIds) => moveVideosToArea(videoIds, 'private'),

  restoreToLibraryBulk: async (videoIds) => {
    const { getState, setState } = libraryStore;
    const result: BulkRestoreOutcome = { ok: 0, failed: 0, noPermission: false };
    if (videoIds.length === 0) {
      return result;
    }
    if (!(await hasVideoPermission())) {
      return { ...result, noPermission: true };
    }
    const db = await openDatabase();
    const flagFlips = new Map<string, VideoRow>();
    for (const id of videoIds) {
      const row = getState().videos.get(id);
      if (!row || row.is_missing === 1) {
        continue;
      }
      // Legacy hidden row (pre-v2.4): a flag flip is enough.
      if (row.storage === 'gallery') {
        if (row.is_hidden === 1) {
          await videosRepo.setHidden(db, id, false);
          flagFlips.set(id, { ...row, is_hidden: 0 });
          result.ok += 1;
        }
        continue;
      }
      // Vault (hidden) or private-folder row: export the file back to the
      // gallery. privateToGallery relinks the row to the NEW asset id itself.
      if (row.is_hidden === 1 || row.folder_id === PRIVATE_FOLDER_ID) {
        const outcome = await privateToGallery(row);
        if (outcome === 'ok') {
          result.ok += 1;
        } else if (outcome === 'no-permission') {
          result.noPermission = true;
          break; // permission vanished mid-run — stop, report
        } else {
          result.failed += 1;
        }
      }
    }
    if (flagFlips.size > 0) {
      const videos = cloneMap(getState().videos);
      for (const [id, v] of flagFlips) {
        videos.set(id, v);
      }
      setState({ videos });
    }
    return result;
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
