import { create } from 'zustand';
import { toError } from '../domain/toError';
import * as MediaLibrary from 'expo-media-library/legacy';
import { openDatabase } from '../data/db';
import { SETTINGS_KEYS, getSetting, setSetting } from '../data/settingsRepo';
import * as videosRepo from '../data/videosRepo';
import * as foldersRepo from '../data/foldersRepo';
import * as commentsRepo from '../data/commentsRepo';
import type { FolderRow, VideoRow, VideoScanInput } from '../data/types';
import { useUserFoldersStore } from './userFoldersStore';
import { isSeen as domainIsSeen, stepWatch } from '../domain/seenRules';
import { normalizeEpochMs } from '../domain/timestamp';
import { isLibraryVisible } from '../domain/visibility';
import {
  UNSORTED_DISPLAY_NAME,
  UNSORTED_FOLDER_ID,
  mapAlbumTitleToDisplayName,
} from '../domain/folderMapping';
import * as privateStore from '../services/privateStore';
import { visibleRows } from '../domain/decoy';
import { isDecoySession } from './decoyStore';
import { materializePlain } from '../services/videoCrypto';
import { useLeakStore } from './leakStore';
import type { LeakEntry } from '../domain/leakScan';
import { journalPendingDeletes, removePendingDeletes } from '../services/deleteRecovery';
import { hasVideoPermission } from '../services/permissions';
import { appendErrorLog } from '../ui/errorLog';

/**
 * Library store — in-memory mirror of the DB (Map by id).
 * Every mutation is write-through: update DB, then update store (plan 3).
 */
export type FolderCounts = { total: number; unseen: number };

export const PSEUDO_ALL = 'all';
export const PSEUDO_LIKED = 'liked';
/** The automatic folder that groups every encrypted video. */
export const PSEUDO_ENCRYPTED = 'encrypted';

/** Outcome of a hide/unhide/export move (v2.4 — these are FILE moves now). */
type PrivateMoveOutcome = 'ok' | 'no-op' | 'denied' | 'no-permission' | 'error';

/** v2.5 — outcome of a BULK move into a private area. */
type BulkMoveOutcome = {
  /** rows that ended up in the target state */
  moved: number;
  /** the (single) system delete dialog was denied — the gallery part rolled
   *  back. VAULT only: an app-only survivor stays app-only (8.2.0), so an
   *  app-only batch never reports a denial. */
  denied: boolean;
  /** per-file copy/move failures */
  failed: number;
  /** rows already in the target state */
  noOp: number;
  /** media permission missing before the gallery part could run */
  noPermission: boolean;
  /** 8.2.2 — APP-ONLY only: originals that could NOT be removed from the
   *  gallery. They are registered as leaks (amber shield + the More sheet
   *  row) and the copy stays in the app, but the user must be TOLD, not left
   *  to notice a badge: the screen's toast names this number. */
  survivors: number;
};

/** v3.0 — progress reporter for bulk operations (drives the busy bar). */
type BulkProgress = (done: number, total: number) => void;

/**
 * M7 (review) — the rollback half of a bulk move: put the gallery rows back
 * and drop the sandbox copies the move had made.
 *
 * Both call sites awaited `db.withTransactionAsync` bare, so a DB failure
 * rejected out of the whole bulk move — the screen's busy bar stayed up (it
 * only cleared in .then) and the caller got an unhandled rejection instead of
 * an outcome. A failure here now logs, un-publishes the affected ids (their DB
 * rows are still gallery rows — the transaction is atomic) and returns, so the
 * operation finishes with honest counts.
 */
async function rollBackGalleryCopies(
  db: Awaited<ReturnType<typeof openDatabase>>,
  copies: readonly { id: string; original: VideoRow; copy: { uri: string } }[],
  pendingUpdates: Map<string, VideoRow>,
): Promise<void> {
  try {
    await db.withTransactionAsync(async () => {
      for (const g of copies) {
        await videosRepo.revertToGallery(db, g.id, {
          uri: g.original.uri,
          filename: g.original.filename,
          isHidden: g.original.is_hidden === 1,
          folderId: g.original.folder_id,
        });
      }
    });
    // Full-review fix 2 — the sandbox copies are deleted only AFTER the
    // revert committed. Deleting them inside the transaction meant a DB
    // failure rolled the rows back to private while their files — the only
    // remaining copies — were already gone.
    for (const g of copies) {
      privateStore.deletePrivateFile(g.copy.uri);
      pendingUpdates.delete(g.id);
    }
  } catch (error) {
    const err = toError(error);
    appendErrorLog({
      message: `[libraryStore] gallery rollback failed (${copies.length} row(s)): ${err.message}`,
      stack: err.stack,
      at: Date.now(),
    });
    for (const g of copies) {
      pendingUpdates.delete(g.id);
    }
  }
}

/** v2.5 — outcome of a bulk restore to the phone gallery (unhide / private folder). */
type BulkRestoreOutcome = {
  ok: number;
  failed: number;
  noPermission: boolean;
};

// Serializes addWatchTime calls: two flushes racing each other would both read
// the same watched_ms baseline and the later write would drop the earlier
// delta (read-modify-write without a queue).
let watchTimeQueue: Promise<void> = Promise.resolve();
type LibraryState = {
  hydrated: boolean;
  /** PERFORMANCE CONTRACT (comprehensive-audit finding 4.4): addWatchTime
   *  mutates the watched row IN PLACE inside this SAME Map reference (v3.2
   *  surgical update — a NEW Map is published only when the seen flag flips,
   *  so derived collections like folder unseen-counts still refresh). The
   *  Map's identity is therefore NOT a change signal for watched_ms: new
   *  components must subscribe per-row via `s.videos.get(id)` or the
   *  selectVideoById(id) selector exported next to the store, and must
   *  never derive watched/seen state from the Map as a whole. */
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
  /** v6.1 — in-app rename: set/clear the display-name override. The file on
   *  disk is never touched. */
  setCustomName: (videoId: string, name: string | null) => Promise<void>;
  markUnseen: (videoId: string) => Promise<void>;
  resetWatchHistory: () => Promise<void>;
  /** v2.4: REAL hide/unhide — the file physically moves between the phone
   *  gallery and the app-private vault (see services/privateStore.ts). */
  setVideoHidden: (videoId: string, hidden: boolean) => Promise<PrivateMoveOutcome>;
  /** v2.6: mark a video "خاص بالتطبيق" — the file moves into the app sandbox
   *  (invisible to every other app) while the row KEEPS its folder and stays
   *  visible in the reels. Undo = movePrivateToGallery / restoreToLibraryBulk. */
  setVideoAppOnly: (videoId: string) => Promise<PrivateMoveOutcome>;
  /** v2.5: bulk hide (gallery originals removed with ONE system dialog). */
  hideVideosBulk: (videoIds: string[], onProgress?: BulkProgress) => Promise<BulkMoveOutcome>;
  /** v2.6: bulk mark "خاص بالتطبيق" (ONE system dialog for originals); each
   *  video stays in its own folder. */
  markVideosAppOnlyBulk: (
    videoIds: string[],
    onProgress?: BulkProgress,
  ) => Promise<BulkMoveOutcome>;
  /** v2.6: bulk restore to the phone gallery — un-hides vault rows, returns
   *  app-only rows (export + relink), flips legacy hidden flags. A HIDDEN
   *  app-only row goes back to its app-only state (not to the gallery). */
  restoreToLibraryBulk: (
    videoIds: string[],
    onProgress?: BulkProgress,
  ) => Promise<BulkRestoreOutcome>;
  /** v2.4: move a private (non-hidden) download back into the phone gallery. */
  movePrivateToGallery: (videoId: string) => Promise<PrivateMoveOutcome>;
  /** v2.4: register a finished link download in the private downloads folder. */
  /** v2.4: one-shot duration back-fill for rows created without metadata. */
  backfillDuration: (videoId: string, durationMs: number) => Promise<void>;
  /** v2.2: files were deleted from the DEVICE — soft-miss the rows so the
   *  feeds/folders stop showing them while likes/comments survive. */
  markVideosMissing: (videoIds: string[]) => void;
  /** v8: record measured file sizes (bytes) for the size sort / analyzer. */
  applyVideoSizes: (sizes: ReadonlyMap<string, number>) => void;

  bumpCommentCount: (videoId: string, delta: number) => void;
};

function cloneMap<K, V>(map: Map<K, V>): Map<K, V> {
  return new Map(map);
}

function logMoveFailure(where: string, error: unknown): void {
  const err = toError(error);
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
  try {
    return await privateToGalleryInner(row);
  } catch (error) {
    logMoveFailure('export-to-gallery(uncaught)', error);
    return 'error';
  }
}

async function privateToGalleryInner(row: VideoRow): Promise<PrivateMoveOutcome> {
  const { getState, setState } = libraryStore;
  if (!(await hasVideoPermission())) {
    return 'no-permission';
  }
  let asset: MediaLibrary.Asset & { albumId?: string };
  const plain = await materializePlain(row);
  if (!plain.ok) {
    logMoveFailure('export-to-gallery(decrypt)', new Error(plain.reason));
    return 'error';
  }
  try {
    // M3 (review) — this call now READS THE NEW ASSET BACK and throws when it
    // cannot prove the gallery copy holds the same bytes as plain.uri. The
    // failure lands here, BEFORE the folder/relink work below, so the row is
    // still the private row and the sandbox file is still the video.
    asset = await privateStore.exportPrivateToGallery(plain.uri);
  } catch (error) {
    plain.release();
    logMoveFailure('export-to-gallery', error);
    return 'error';
  }
  plain.release();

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
    // v6.5.2 — same normalization as mediaSync (see the note there).
    file_created_at:
      asset.creationTime > 0 ? normalizeEpochMs(asset.creationTime) : row.file_created_at,
    file_modified_at:
      asset.modificationTime != null && asset.modificationTime > 0
        ? normalizeEpochMs(asset.modificationTime)
        : null,
  };

  const db = await openDatabase();
  // FK: the target folder row must exist before the relinked row references it.
  await foldersRepo.upsertFolders(db, folderInputs);
  await videosRepo.relinkToGallery(db, row.id, scan);
  // G-02 (phase-5 audit) — the gallery asset came back under a NEW id: the
  // DB membership rows were re-pointed inside the relink transaction above;
  // the in-memory «مجلداتي» lists must follow or the video disappears from
  // every user folder until the next full store re-hydrate.
  useUserFoldersStore.getState().relinkVideoId(row.id, scan.id);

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
    is_private: 0,
    is_missing: 0,
    is_encrypted: 0,
    size_bytes: null, // the exported plain file is re-measured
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

/** v2.6 — un-hide an APP-ONLY row: the file comes back from the vault area
 * to the app-only area (both inside the sandbox — instant rename, no dialog,
 * no permission needed) and the row returns to its folder still app-only.
 * Used by setVideoHidden(false) and restoreToLibraryBulk so a hidden app-only
 * video never silently loses its mark. */
async function appOnlyUnhide(row: VideoRow): Promise<PrivateMoveOutcome> {
  const { getState, setState } = libraryStore;
  try {
    const moved = await privateStore.moveWithinPrivate(row.uri, row.filename, 'private');
    const db = await openDatabase();
    await videosRepo.convertToPrivate(db, row.id, {
      uri: moved.uri,
      filename: moved.filename,
      hidden: false,
      appOnly: true,
    });
    const videos = cloneMap(getState().videos);
    videos.set(row.id, {
      ...row,
      uri: moved.uri,
      filename: moved.filename,
      is_hidden: 0,
      is_private: 1,
    });
    setState({ videos });
    return 'ok';
  } catch (error) {
    logMoveFailure('app-only-unhide', error);
    return 'error';
  }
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
  encrypted: FolderCounts;
} {
  let all = { total: 0, unseen: 0 };
  let liked = { total: 0, unseen: 0 };
  const encrypted = { total: 0, unseen: 0 };
  for (const v of videos.values()) {
    if (!isLibraryVisible(v)) {
      continue;
    }
    all.total += 1;
    if (v.is_seen === 0) {
      all.unseen += 1;
    }
    if (v.is_encrypted === 1) {
      encrypted.total += 1;
      if (v.is_seen === 0) {
        encrypted.unseen += 1;
      }
    }
    if (v.liked === 1) {
      liked.total += 1;
      if (v.is_seen === 0) {
        liked.unseen += 1;
      }
    }
  }
  return { all, liked, encrypted };
}

/* v6.8.1 — computeHiddenCount was removed: the hidden folder's video count
 * is not DISPLAYED anywhere in the app anymore (no header line, no card
 * subtitle, no settings row, no stats tile), so the helper was dead code. */

/** Is this row already sitting in the given private area? (pure helper)
 *  v2.6: 'private' means the app-only MARK (is_private=1) — not a folder. */
function isInPrivateArea(v: VideoRow, area: 'vault' | 'private'): boolean {
  if (v.storage !== 'private') {
    return false;
  }
  if (area === 'vault') {
    return v.is_hidden === 1;
  }
  return v.is_hidden === 0 && v.is_private === 1;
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
 * v2.5/v2.6 — the ONE engine behind every move into a private area (single or
 * bulk, hide or app-only mark). BULK-SAFE by construction:
 *
 * 1. Sandbox-internal moves (downloads/vault/app-only -> target) are instant
 *    renames — no dialog — and commit one by one.
 * 2. GALLERY rows are COPIED one by one first (a failed copy skips that row
 *    and loses nothing), each row is flipped to private, and only THEN are the
 *    gallery originals removed with a SINGLE deleteAssetsAsync call — ONE
 *    system confirm dialog for the whole batch (Android 13+). A denial rolls
 *    the gallery part completely back for the VAULT; for the APP-ONLY mark
 *    (8.2.0) a surviving original keeps the row app-only and is registered
 *    as a leak for him to delete himself. The already-committed sandbox moves
 *    stay moved either way.
 *
 * v2.6: the target folder NEVER changes — an app-only video stays in its
 * folder (is_private=1 is a mark, not a move between folders).
 *
 * The in-memory store is published ONCE at the end, so callers never observe
 * a half-updated Map.
 *
 * Full-review fix 1 — moves are SERIALIZED (finding 13): two overlapping
 * moves (a single hide racing a bulk hide, two screens at once) used to run
 * interleaved — both could copy the same gallery row and stack their system
 * delete dialogs. A shared queue runs one move at a time, exactly like the
 * watchTimeQueue below. Sync does NOT take this queue on purpose: its
 * writes are guarded per-row instead (videosRepo applySync/relinkMove check
 * storage = 'gallery'), so a long move never stalls a sync and a sync can
 * never overwrite a row a move just made private.
 */
let moveQueue: Promise<unknown> = Promise.resolve();

type VideosHiddenListener = (ids: readonly string[]) => void;
const videosHiddenListeners = new Set<VideosHiddenListener>();

/**
 * Encryption default change — videoEncryption subscribes here (the opposite
 * import direction would be a libraryStore <-> videoEncryption cycle) to
 * encrypt videos the moment they are hidden. Fires after a move-to-vault
 * batch commits, with only the ids that actually moved.
 */
export function onVideosHidden(listener: VideosHiddenListener): () => void {
  videosHiddenListeners.add(listener);
  return () => {
    videosHiddenListeners.delete(listener);
  };
}

function moveVideosToArea(
  videoIds: readonly string[],
  area: 'vault' | 'private',
  onProgress?: BulkProgress,
): Promise<BulkMoveOutcome> {
  const run = moveQueue.then(() => moveVideosToAreaInner(videoIds, area, onProgress));
  // The queue itself must never reject (a failed move must not block the next).
  moveQueue = run.catch(() => undefined);
  return run;
}

async function moveVideosToAreaInner(
  videoIds: readonly string[],
  area: 'vault' | 'private',
  onProgress?: BulkProgress,
): Promise<BulkMoveOutcome> {
  const { getState, setState } = libraryStore;
  const hidden = area === 'vault';
  const result: BulkMoveOutcome = {
    moved: 0,
    denied: false,
    failed: 0,
    noOp: 0,
    noPermission: false,
    survivors: 0,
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

  let db: Awaited<ReturnType<typeof openDatabase>>;
  try {
    db = await openDatabase();
  } catch (error) {
    // A dead DB must fail the batch, not throw out of the action.
    logMoveFailure(`move-to-${area}(open-db)`, error);
    result.failed = rows.length;
    return result;
  }
  let done = 0;
  const report = (): void => {
    done += 1;
    onProgress?.(done, rows.length);
  };

  const pendingUpdates = new Map<string, VideoRow>();
  // 8.2.0 — surviving originals of APP-ONLY moves, registered as leaks once
  // the batch is done (see the survivors branch below).
  const leaks: LeakEntry[] = [];
  const galleryCopies: {
    id: string;
    original: VideoRow;
    copy: { uri: string; filename: string };
  }[] = [];

  for (const row of rows) {
    if (isInPrivateArea(row, area)) {
      result.noOp += 1;
      report();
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
          appOnly: area === 'private',
        });
        pendingUpdates.set(row.id, {
          ...row,
          uri: moved.uri,
          filename: moved.filename,
          storage: 'private',
          is_hidden: hidden ? 1 : 0,
          is_private: area === 'private' ? 1 : row.is_private,
        });
        result.moved += 1;
      } catch (error) {
        logMoveFailure(`move-to-${area}(sandbox)`, error);
        result.failed += 1;
      }
      report();
      continue;
    }
    // Gallery row: copy now, delete the original after the whole batch.
    // v5.7 — row.uri is passed as the copy FALLBACK: on devices where
    // getAssetInfoAsync throws for every row (EXIF re-read), the move used
    // to fail wholesale; the content:// address copies just as well.
    try {
      const copy = await privateStore.copyGalleryFileToPrivate(
        row.id,
        row.filename,
        area,
        row.uri,
      );
      await videosRepo.convertToPrivate(db, row.id, {
        uri: copy.uri,
        filename: copy.filename,
        hidden,
        appOnly: area === 'private',
      });
      // v3.2 — journal AFTER the row is private (a journaled id always has
      // its sandbox copy): if the process dies during the batch delete
      // below — the system dialog "backgrounds" the app, Android may kill
      // it — boot recovery finishes the delete instead of leaving the
      // original exposed forever.
      await journalPendingDeletes([
        {
          id: row.id,
          uri: row.uri,
          filename: row.filename,
          folderId: row.folder_id,
          isHidden: row.is_hidden === 1,
        },
      ]);
      galleryCopies.push({ id: row.id, original: row, copy });
      pendingUpdates.set(row.id, {
        ...row,
        uri: copy.uri,
        filename: copy.filename,
        storage: 'private',
        is_hidden: hidden ? 1 : 0,
        is_private: area === 'private' ? 1 : row.is_private,
      });
    } catch {
      // already logged inside privateStore — the row stays a gallery row
      result.failed += 1;
    }
    report();
  }

  if (galleryCopies.length > 0) {
    if (!(await hasVideoPermission())) {
      // No permission: roll the gallery part back, keep the sandbox moves.
      result.noPermission = true;
      result.failed += galleryCopies.length;
      await removePendingDeletes(galleryCopies.map((g) => g.id));
      await rollBackGalleryCopies(db, galleryCopies, pendingUpdates);
    } else {
      // v5.7 — PARTIAL-DELETE-SAFE batch delete. The native deleteAssets
      // walks id-by-id and can die midway ("3 of 20 deleted, then error").
      // Copies whose original is CONFIRMED gone keep their private state —
      // deleting those would destroy the user's only remaining copy — and
      // only the SURVIVORS roll back to their gallery rows.
      //
      // 8.2.0 — THE TWO DESTINATIONS DIFFER ON SURVIVORS (his choice):
      //  - VAULT (hidden): a survivor still rolls back, exactly as before. A
      //    hidden video whose original survived must never stay hidden here
      //    while it is still visible in every other app — that is the
      //    privacy lie the rollback exists to prevent.
      //  - APP-ONLY (private): the survivor keeps the row app-only AND keeps
      //    the sandbox copy, and the surviving original is registered as a
      //    leak so HE deletes it from the gallery himself (the shield badge
      //    turns amber and the video's More sheet offers the original). The
      //    copy is his only guaranteed copy, so it is never deleted here.
      const outcome = await privateStore.deleteFromGalleryWithSurvivors(
        galleryCopies.map((g) => g.id),
      );
      await removePendingDeletes(galleryCopies.map((g) => g.id));
      const survivorIds = new Set(outcome.survivors);
      const keepPrivate = galleryCopies.filter((g) => !survivorIds.has(g.id));
      const survivors = galleryCopies.filter((g) => survivorIds.has(g.id));
      result.moved += keepPrivate.length;
      if (survivors.length > 0 && area === 'private') {
        result.moved += survivors.length;
        result.survivors = survivors.length;
        leaks.push(
          ...survivors.map((g): LeakEntry => ({ videoId: g.id, assetId: g.id, by: 'id' })),
        );
      } else if (survivors.length > 0) {
        // Full denial keeps the old "denied" signal (nothing moved);
        // a partial failure counts the survivors as per-file failures.
        result.denied = keepPrivate.length === 0;
        result.failed += survivors.length;
        // 8.1.x M7 — their hardened helper: a dying rollback
        // transaction logs and un-publishes instead of rejecting out
        // of the bulk move. Called with OUR survivor set (8.2.0 keeps
        // app-only survivors out of this branch entirely).
        await rollBackGalleryCopies(db, survivors, pendingUpdates);
      }
    }
  }
  if (pendingUpdates.size > 0) {
    const videos = cloneMap(getState().videos);
    for (const [id, v] of pendingUpdates) {
      videos.set(id, v);
    }
    setState({ videos });
  }
  if (leaks.length > 0) {
    // The rows are already private and their copies already committed, so a
    // registry failure must not fail the move — it only costs the warning
    // until the next sync finds the same originals again.
    try {
      await useLeakStore.getState().addLeaks(leaks);
    } catch (error) {
      logMoveFailure(`move-to-${area}(leaks)`, error);
    }
  }
  // 8.1.x (full-review) — every committed entry of a VAULT move is newly
  // hidden (no-ops and rollbacks never reach pendingUpdates): the
  // encrypt-on-hide queue listens here.
  if (hidden && pendingUpdates.size > 0 && videosHiddenListeners.size > 0) {
    const hiddenIds = [...pendingUpdates.keys()];
    for (const listener of videosHiddenListeners) {
      try {
        listener(hiddenIds);
      } catch {
        // A listener must never break the move itself.
      }
    }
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
    // Prompt 5: a decoy session never sees app-only / hidden rows.
    const shown = visibleRows(videos, isDecoySession());
    const videoMap = new Map(shown.map((v) => [v.id, v]));
    const shownCounts: Record<string, number> = isDecoySession()
      ? Object.fromEntries(Object.entries(counts).filter(([id]) => videoMap.has(id)))
      : counts;
    set({
      hydrated: true,
      videos: videoMap,
      folders: new Map(folders.map((f) => [f.id, f])),
      commentCounts: shownCounts,
      lastSyncAt: lastSyncRaw ? Number(lastSyncRaw) || null : null,
    });
  },

  applySyncResult: ({ videos: freshVideos, folders: freshFolders }) => {
    // Full replace (the DB is the source of truth): a merge would keep rows
    // whose id changed (relink) or that vanished from the DB forever.
    set({
      videos: new Map(visibleRows(freshVideos, isDecoySession()).map((v) => [v.id, v])),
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
      // v6.1 — append-only watch event for the stats screen. Fire-and-forget
      // from the queue's perspective is NOT ok (a reject would kill the
      // chain), so it is awaited like the rest; the INSERT is trivial.
      await videosRepo.recordWatchEvent(db, videoId, deltaMs, Date.now());

      // v3.2 — SURGICAL store update. The old code cloned the WHOLE videos
      // Map every flush (every 5 s of playback), which re-rendered every
      // component selecting `s.videos` (folders tab + every mounted feed)
      // mid-playback — a real stutter source on large libraries.
      //
      // Mutating the row inside the SAME Map reference and passing that same
      // reference to set() means: subscribers of `s.videos` see an identical
      // reference and skip rendering, while subscribers of
      // `s.videos.get(thisVideo)` re-render exactly when this row changes.
      // A seen FLIP still publishes a NEW Map (rare event) so derived
      // collections (folder unseen counts) refresh immediately.
      const seenFlipped = current.is_seen === 0 && newSeen === 1;
      const live = get().videos;
      const base = live.get(videoId) ?? current;
      const updated: VideoRow = {
        ...base,
        watched_ms: step.watchedMs,
        is_seen: newSeen,
        seen_at: newSeen === 1 ? (base.seen_at ?? current.seen_at ?? Date.now()) : base.seen_at,
      };
      if (seenFlipped) {
        const next = new Map(live);
        next.set(videoId, updated);
        set({ videos: next });
      } else {
        live.set(videoId, updated);
        set({ videos: live });
      }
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

  // v6.1 — in-app rename: display-name override only (the file is untouched).
  setCustomName: async (videoId, name) => {
    const current = get().videos.get(videoId);
    if (!current) {
      return;
    }
    const trimmed = name == null ? '' : name.trim();
    const clean = trimmed.length === 0 ? null : trimmed.slice(0, 120);
    const db = await openDatabase();
    await videosRepo.setCustomName(db, videoId, clean);
    const next = cloneMap(get().videos);
    next.set(videoId, { ...current, custom_name: clean });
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
        try {
          const db = await openDatabase();
          await videosRepo.setHidden(db, videoId, false);
          const next = cloneMap(get().videos);
          next.set(videoId, { ...current, is_hidden: 0 });
          set({ videos: next });
          return 'ok';
        } catch (error) {
          logMoveFailure('unhide-legacy', error);
          return 'error';
        }
      }
      // v2.6: a hidden APP-ONLY row returns to its app-only state in its
      // folder (both areas are inside the sandbox — no export, no dialog).
      if (current.is_private === 1) {
        return await appOnlyUnhide(current);
      }
      return await privateToGallery(current);
    }

    // ---- HIDE (single) — delegated to the shared bulk engine: same safety
    // (copy first, ONE system dialog, rollback on denial). ----
    const bulk = await moveVideosToArea([videoId], 'vault');
    return bulkToSingleOutcome(bulk);
  },

  setVideoAppOnly: async (videoId) => {
    const current = get().videos.get(videoId);
    if (!current || isInPrivateArea(current, 'private')) {
      return 'no-op';
    }
    const bulk = await moveVideosToArea([videoId], 'private');
    return bulkToSingleOutcome(bulk);
  },

  hideVideosBulk: async (videoIds, onProgress) => moveVideosToArea(videoIds, 'vault', onProgress),

  markVideosAppOnlyBulk: async (videoIds, onProgress) =>
    moveVideosToArea(videoIds, 'private', onProgress),

  restoreToLibraryBulk: async (videoIds, onProgress) => {
    const { getState, setState } = libraryStore;
    const result: BulkRestoreOutcome = { ok: 0, failed: 0, noPermission: false };
    if (videoIds.length === 0) {
      return result;
    }
    let db: Awaited<ReturnType<typeof openDatabase>>;
    try {
      if (!(await hasVideoPermission())) {
        return { ...result, noPermission: true };
      }
      db = await openDatabase();
    } catch (error) {
      logMoveFailure('restore-bulk(init)', error);
      return result;
    }
    const flagFlips = new Map<string, VideoRow>();
    // v3.0: pre-resolve the batch (bounded by the 20-selection cap) so
    // progress is reported against a stable total.
    const rows: VideoRow[] = [];
    for (const id of videoIds) {
      const row = getState().videos.get(id);
      if (row && row.is_missing === 0) {
        rows.push(row);
      }
    }
    let done = 0;
    const report = (): void => {
      done += 1;
      onProgress?.(done, rows.length);
    };
    for (const row of rows) {
      // Legacy hidden row (pre-v2.4): a flag flip is enough.
      if (row.storage === 'gallery') {
        if (row.is_hidden === 1) {
          try {
            await videosRepo.setHidden(db, row.id, false);
            flagFlips.set(row.id, { ...row, is_hidden: 0 });
            result.ok += 1;
          } catch (error) {
            logMoveFailure('restore-bulk(flag-flip)', error);
            result.failed += 1;
          }
        }
        report();
        continue;
      }
      if (row.is_hidden === 1) {
        // Vault row. v2.6: an app-only row that was hidden goes back to its
        // app-only state (still invisible to other apps); a normal vault row
        // is exported to the gallery (privateToGallery relinks the row to the
        // NEW asset id itself).
        const outcome =
          row.is_private === 1 ? await appOnlyUnhide(row) : await privateToGallery(row);
        if (outcome === 'ok') {
          result.ok += 1;
        } else if (outcome === 'no-permission') {
          result.noPermission = true;
          report();
          break; // permission vanished mid-run — stop, report
        } else {
          result.failed += 1;
        }
        report();
        continue;
      }
      // Non-hidden app-only row: hand the file back to the phone gallery.
      if (row.is_private === 1) {
        const outcome = await privateToGallery(row);
        if (outcome === 'ok') {
          result.ok += 1;
        } else if (outcome === 'no-permission') {
          result.noPermission = true;
          report();
          break;
        } else {
          result.failed += 1;
        }
        report();
        continue;
      }
      report();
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

  applyVideoSizes: (sizes) => {
    if (sizes.size === 0) {
      return;
    }
    const next = cloneMap(get().videos);
    for (const [id, bytes] of sizes) {
      const v = next.get(id);
      if (v) {
        next.set(id, { ...v, size_bytes: bytes });
      }
    }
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

/**
 * Comprehensive-audit finding 4.4 — the sanctioned per-row selector.
 *
 * addWatchTime deliberately mutates the row inside the SAME videos Map
 * reference (see the PERFORMANCE CONTRACT on LibraryState.videos), so a
 * component selecting the WHOLE Map never re-renders on watched_ms changes,
 * while a component selecting the single row re-renders exactly when that
 * row changes. Use this helper (or `s.videos.get(id)` directly) instead of
 * subscribing to the Map itself:
 *
 *   const video = useLibraryStore(selectVideoById(id));
 *
 * Returns null for unknown/removed ids so callers can render a fallback
 * without optional chaining everywhere (mirrors getVideoById in the repo
 * layer).
 */
export function selectVideoById(
  id: string,
): (state: LibraryState) => VideoRow | null {
  return (state) => state.videos.get(id) ?? null;
}
