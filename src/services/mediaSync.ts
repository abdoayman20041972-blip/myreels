import { AppState } from 'react-native';
import { toError } from '../domain/toError';
import * as MediaLibrary from 'expo-media-library/legacy';
import { openDatabase } from '../data/db';
import * as videosRepo from '../data/videosRepo';
import * as foldersRepo from '../data/foldersRepo';
import * as trashRepo from '../data/trashRepo';
import type { VideoScanInput } from '../data/types';
import {
  UNSORTED_DISPLAY_NAME,
  UNSORTED_FOLDER_ID,
  mapAlbumTitleToDisplayName,
} from '../domain/folderMapping';
import { planSync, type CollectedEntry } from '../domain/syncDiff';
import { normalizeEpochMs } from '../domain/timestamp';
import { dropLeakedInserts, findLeakedOriginals } from '../domain/leakScan';
import type { FingerprintAsset } from '../domain/relink';
import { libraryStore } from '../state/libraryStore';
import { useUserFoldersStore } from '../state/userFoldersStore';
import { useLeakStore } from '../state/leakStore';
import { hasVideoPermission } from './permissions';
import { privateFileExists } from './privateStore';
import { appendErrorLog } from '../ui/errorLog';

/**
 * Media sync (plan 5.2): full + incremental scan, diff, relink, mutex,
 * debounced listeners. Only one sync at a time; a trigger during a run
 * schedules exactly one follow-up run.
 */

type SyncResult = {
  added: number;
  updated: number;
  missing: number;
  relinked: number;
};

/**
 * Explicit outcome: a null-returning API made callers show "done" even when
 * the scan failed silently (finding F18 — 0 videos + "last scan: never" while
 * the release build swallowed the thrown error).
 */
type SyncOutcome =
  | { status: 'ok'; result: SyncResult }
  | { status: 'skipped'; reason: 'permission' | 'busy' }
  | { status: 'failed'; error: Error };

const PAGE_SIZE = 200;
const LISTENER_DEBOUNCE_MS = 1500;
/** v5.7 — a focus-triggered sync within this window of the last COMPLETED
 *  one is skipped (a media-change event always overrides immediately):
 *  cold start + AppState transitions + the boot-time gallery operations used
 *  to queue two/three FULL MediaStore re-paginations back to back. */
/** 8.2.0 — the floor for a foreground re-sync, and it only runs at all when a
 *  media change is pending (minutes, not seconds: the scan used to run on
 *  nearly every return to the app). */
const FOREGROUND_SYNC_FLOOR_MS = 2 * 60_000;

let syncing = false;
let followUpRequested = false;
let listenersStarted = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let lastSyncFinishedAt = 0;
let mediaChangePending = false;

function assetToScanInput(
  asset: MediaLibrary.Asset,
  folderId: string,
): VideoScanInput {
  return {
    id: asset.id,
    uri: asset.uri,
    filename: asset.filename,
    folder_id: folderId,
    duration_ms: Math.round((asset.duration ?? 0) * 1000), // MediaLibrary seconds -> ms
    width: asset.width ?? null,
    height: asset.height ?? null,
    // v6.5.2 — creationTime is documented in SECONDS but some Android
    // providers hand it over already in ms; the blind ×1000 corrupted such
    // rows into far-future years. normalizeEpochMs takes either shape.
    file_created_at: normalizeEpochMs(asset.creationTime ?? 0),
    file_modified_at: normalizeEpochMs(asset.modificationTime ?? 0),
  };
}

async function collectAssets(
  onProgress?: (found: number) => void,
): Promise<{ collected: Map<string, CollectedEntry>; totalVideoCount: number | null }> {
  const albums = await MediaLibrary.getAlbumsAsync({ includeSmartAlbums: false });
  const collected = new Map<string, CollectedEntry>();
  let found = 0;

  const addAsset = (asset: MediaLibrary.Asset, albumId: string | null, albumTitle: string) => {
    if (collected.has(asset.id)) {
      return; // a video belongs to exactly ONE folder: first album wins
    }
    collected.set(asset.id, {
      scan: assetToScanInput(asset, albumId ?? UNSORTED_FOLDER_ID),
      albumId,
      albumTitle,
    });
  };

  for (const album of albums) {
    let after: string | undefined;
    for (;;) {
      const page = await MediaLibrary.getAssetsAsync({
        album: album,
        mediaType: MediaLibrary.MediaType.video,
        first: PAGE_SIZE,
        after,
      });
      for (const asset of page.assets) {
        addAsset(asset, album.id, album.title);
      }
      found += page.assets.length;
      onProgress?.(found);
      if (!page.hasNextPage || !page.endCursor) {
        break;
      }
      after = page.endCursor;
    }
  }

  // Sweep ALL videos once and pick up assets that are in NO album — they go to
  // the unsorted folder (plan 5.2 / plan 1). Without this sweep the unsorted
  // folder can never be populated, because the album loop above only ever sees
  // album members.
  // v5.5 — the sweep is SKIPPED when the library reports the same total the
  // album loop already collected (every video lives in an album): that is
  // half the MediaStore traffic for organized libraries. totalCount is
  // optional on some platforms — when it is missing (or disagrees) the sweep
  // always runs, exactly like v5.2.
  let totalVideoCount: number | null = null;
  try {
    const probe = await MediaLibrary.getAssetsAsync({
      mediaType: MediaLibrary.MediaType.video,
      first: 1,
    });
    totalVideoCount = typeof probe.totalCount === 'number' ? probe.totalCount : null;
  } catch {
    totalVideoCount = null;
  }
  if (totalVideoCount !== collected.size) {
    let sweepAfter: string | undefined;
    for (;;) {
      const page = await MediaLibrary.getAssetsAsync({
        mediaType: MediaLibrary.MediaType.video,
        first: PAGE_SIZE,
        after: sweepAfter,
      });
      for (const asset of page.assets) {
        addAsset(asset, null, '');
      }
      if (!page.hasNextPage || !page.endCursor) {
        break;
      }
      sweepAfter = page.endCursor;
    }
  }
  onProgress?.(collected.size);
  return { collected, totalVideoCount };
}

async function runSync(onProgress?: (found: number) => void): Promise<SyncResult> {
  const db = await openDatabase();
  const { collected, totalVideoCount } = await collectAssets(onProgress);
  const allRows = await videosRepo.getAllVideos(db);
  // Full-review fix 7 — scan-sanity guard. An EMPTY collection while the
  // library probe still reports videos means the scan failed silently
  // (MediaStore hiccup, OEM provider bug): fail the sync honestly instead
  // of flagging every gallery row missing. A PARTIAL collection (some
  // videos unseen) still applies its inserts/updates, but its missing-flags
  // are dropped — flagging from an incomplete scan would hide videos that
  // are fine (soft-missing only, but wrong).
  if (collected.size === 0 && (totalVideoCount ?? 0) > 0) {
    throw new Error(
      `scan returned 0 assets while MediaStore reports ${String(totalVideoCount)} videos`,
    );
  }
  const scanComplete = totalVideoCount == null || collected.size >= totalVideoCount;
  // v2.4: private rows (link downloads + the hidden vault) live in the app
  // sandbox — the MediaStore scan can never see them, so they MUST stay out
  // of the diff or they would all be flagged missing on every sync.
  const existing = allRows.filter((v) => v.storage === 'gallery');

  // Their missing state comes from the DISK instead: a vanished file flags
  // the row, a reappearing file (or a stale flag from a race) clears it.
  for (const row of allRows) {
    if (row.storage !== 'private') {
      continue;
    }
    const exists = privateFileExists(row.uri);
    if (!exists && row.is_missing === 0) {
      await videosRepo.setMissingState(db, row.id, true);
    } else if (exists && row.is_missing === 1) {
      await videosRepo.setMissingState(db, row.id, false);
    }
  }

  // Folders: one per album + unsorted + the private downloads folder. A
  // video belongs to exactly ONE folder.
  const folderInputs: foldersRepo.FolderInput[] = [];
  const seenAlbumIds = new Set<string>();
  for (const entry of collected.values()) {
    if (entry.albumId && !seenAlbumIds.has(entry.albumId)) {
      seenAlbumIds.add(entry.albumId);
      folderInputs.push({
        id: entry.albumId,
        album_title: entry.albumTitle,
        display_name: mapAlbumTitleToDisplayName(entry.albumTitle),
        created_at: Date.now(),
      });
    }
  }
  folderInputs.push({
    id: UNSORTED_FOLDER_ID,
    album_title: 'Unsorted',
    display_name: UNSORTED_DISPLAY_NAME,
    created_at: Date.now(),
  });
  // v2.6 — NO private folder anymore: "خاص بالتطبيق" is a per-video mark
  // (videos.is_private) and the marked rows keep their own folder_id. Old
  // installs' rows were migrated by DB v5; the stale folders row ('private')
  // is harmless — a folder only renders while it owns visible videos.

  // Pure diff (domain/syncDiff.ts): inserts / updates / soft-missing / relinks.
  const trashedIds = new Set((await trashRepo.getTrashItems(db)).map((t) => t.video_id));
  const plan = planSync(collected, existing, trashedIds);
  if (!scanComplete && plan.missingIds.length > 0) {
    appendErrorLog({
      message: `[mediaSync] partial scan (${collected.size}/${String(totalVideoCount)} videos): ${plan.missingIds.length} missing-flags dropped`,
      at: Date.now(),
    });
    plan.missingIds = [];
  }

  // v3.2 — LEAK GUARD (root fix for the Google-Photos exposure): a live
  // gallery asset that is the ORIGINAL of a private row (the batch delete
  // silently failed / the process died during the system dialog) must
  // (a) NEVER be inserted as an independent row — that is exactly how the
  // "duplicate video, one with sound one without" bug was born — and
  // (b) be reported, so the Folders banner can offer the one-tap fix that
  // deletes the exposed originals.
  const collectedFingerprints = new Map<string, FingerprintAsset>();
  for (const [assetId, entry] of collected) {
    collectedFingerprints.set(assetId, {
      filename: entry.scan.filename,
      durationMs: entry.scan.duration_ms,
      width: entry.scan.width,
      height: entry.scan.height,
    });
  }
  const leaks = findLeakedOriginals(collectedFingerprints, allRows);
  const inserts = dropLeakedInserts(plan.inserts, leaks);

  await foldersRepo.upsertFolders(db, folderInputs);
  await videosRepo.applySync(db, {
    inserts,
    updates: plan.updates,
    missingIds: plan.missingIds,
  });
  for (const { oldId, scan } of plan.relinks) {
    await videosRepo.relinkMove(db, oldId, scan);
    // G-02 — keep the in-memory «مجلداتي» membership in step with the DB
    // rows the relink just re-pointed (a moved/renamed file must not fall
    // out of the user's folders until the next hydrate).
    useUserFoldersStore.getState().relinkVideoId(oldId, scan.id);
  }

  // Persist + publish the leak registry (replace semantics — the fresh scan
  // is the truth; a fixed leak simply stops being found).
  await useLeakStore.getState().setLeaks(leaks);

  // Reload everything (<= 1000 rows) and publish to the store once.
  const [allVideos, allFolders] = await Promise.all([
    videosRepo.getAllVideos(db),
    foldersRepo.getAllFolders(db),
  ]);
  libraryStore.getState().applySyncResult({ videos: allVideos, folders: allFolders });

  const now = Date.now();
  // G-10 (phase-5 audit) — one write, not two: setLastSyncAt already persists
  // the timestamp through the settings repo (the old direct setSetting here
  // wrote the identical value a second time on every sync).
  await libraryStore.getState().setLastSyncAt(now);

  return {
    added: inserts.length,
    updated: plan.updates.length,
    missing: plan.missingIds.length,
    relinked: plan.relinks.length,
  };
}

type SyncOptions = {
  manual?: boolean;
  onProgress?: (found: number) => void;
};

/**
 * Runs a sync under a mutex. If a sync is already running, schedules exactly
 * one follow-up run and returns a 'skipped' outcome immediately.
 */
export async function syncLibrary(options: SyncOptions = {}): Promise<SyncOutcome> {
  if (!(await hasVideoPermission())) {
    return { status: 'skipped', reason: 'permission' };
  }
  if (syncing) {
    followUpRequested = true;
    return { status: 'skipped', reason: 'busy' };
  }
  syncing = true;
  libraryStore.getState().setSyncing(true);
  libraryStore.getState().setSyncProgress(0);
  try {
    const result = await runSync((found) => {
      libraryStore.getState().setSyncProgress(found);
      options.onProgress?.(found);
    });
    return { status: 'ok', result };
  } catch (error) {
    const err = toError(error);
    if (__DEV__) {
      console.error('[mediaSync] failed', err);
    }
    // Release builds must not fail silently (F18): record the real error so
    // the shareable diagnostic log can prove why the library stays empty.
    appendErrorLog({
      message: `[mediaSync] ${err.message}`,
      stack: err.stack,
      at: Date.now(),
    });
    return { status: 'failed', error: err };
  } finally {
    syncing = false;
    lastSyncFinishedAt = Date.now();
    libraryStore.getState().setSyncing(false);
    libraryStore.getState().setSyncProgress(null);
    if (followUpRequested) {
      followUpRequested = false;
      // v5.7 — the follow-up inherits the original options (a busy-scheduled
      // pull-to-refresh used to lose its progress wiring).
      setTimeout(() => {
        void syncLibrary(options);
      }, 250);
    }
  }
}

/** Registers app-start / foreground / gallery-change triggers once. */
export function startSyncListeners(): void {
  if (listenersStarted) {
    return;
  }
  listenersStarted = true;

  AppState.addEventListener('change', (state) => {
    if (state !== 'active') {
      return;
    }
    // 8.2.0 — NO blanket foreground re-scan (his complaint: «فحص المعرض» shows
    // up nearly every time he comes back). A return to the foreground only
    // syncs when the gallery ACTUALLY changed (the MediaLibrary listener set
    // the flag) and at most once per FOREGROUND_SYNC_FLOOR_MS, so a burst of
    // encryption deletes settles into one scan instead of a loop. The debounced
    // media listener and pull-to-refresh still sync immediately.
    if (!mediaChangePending) {
      return;
    }
    if (Date.now() - lastSyncFinishedAt < FOREGROUND_SYNC_FLOOR_MS) {
      return;
    }
    void syncLibrary();
  });

  MediaLibrary.addListener(() => {
    mediaChangePending = true;
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      mediaChangePending = false;
      void syncLibrary();
    }, LISTENER_DEBOUNCE_MS);
  });

  void syncLibrary();
}
