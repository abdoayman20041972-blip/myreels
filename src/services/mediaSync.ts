import { AppState } from 'react-native';
import * as MediaLibrary from 'expo-media-library/legacy';
import { openDatabase } from '../data/db';
import * as videosRepo from '../data/videosRepo';
import * as foldersRepo from '../data/foldersRepo';
import { SETTINGS_KEYS, setSetting } from '../data/settingsRepo';
import type { VideoRow, VideoScanInput } from '../data/types';
import { UNSORTED_DISPLAY_NAME, UNSORTED_FOLDER_ID, mapAlbumTitleToDisplayName } from '../domain/folderMapping';
import { fingerprintOf, matchNewAssetToMissing } from '../domain/relink';
import { libraryStore } from '../state/libraryStore';
import { hasVideoPermission } from './permissions';

/**
 * Media sync (plan 5.2): full + incremental scan, diff, relink, mutex,
 * debounced listeners. Only one sync at a time; a trigger during a run
 * schedules exactly one follow-up run.
 */

export type SyncResult = {
  added: number;
  updated: number;
  missing: number;
  relinked: number;
};

const PAGE_SIZE = 200;
const LISTENER_DEBOUNCE_MS = 1500;

let syncing = false;
let followUpRequested = false;
let listenersStarted = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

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
    file_created_at: Math.round((asset.creationTime ?? 0) * 1000),
    file_modified_at: Math.round((asset.modificationTime ?? 0) * 1000),
  };
}

async function collectAssets(
  onProgress?: (found: number) => void,
): Promise<Map<string, { asset: MediaLibrary.Asset; albumId: string | null; albumTitle: string }>> {
  const albums = await MediaLibrary.getAlbumsAsync({ includeSmartAlbums: false });
  const collected = new Map<
    string,
    { asset: MediaLibrary.Asset; albumId: string | null; albumTitle: string }
  >();
  let found = 0;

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
        if (!collected.has(asset.id)) {
          collected.set(asset.id, { asset, albumId: album.id, albumTitle: album.title });
        }
      }
      found += page.assets.length;
      onProgress?.(found);
      if (!page.hasNextPage || !page.endCursor) {
        break;
      }
      after = page.endCursor;
    }
  }
  return collected;
}

async function runSync(onProgress?: (found: number) => void): Promise<SyncResult> {
  const db = await openDatabase();
  const collected = await collectAssets(onProgress);

  const existing = await videosRepo.getAllVideos(db);
  const existingById = new Map(existing.map((v) => [v.id, v]));
  const presentIds = new Set(collected.keys());

  // Folders: one per album + unsorted. A video belongs to exactly ONE folder.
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

  const inserts: VideoScanInput[] = [];
  const updates: VideoScanInput[] = [];

  // Relink: match NEW assets to missing rows by fingerprint before marking missing.
  const missingCandidates = existing.filter((v) => !presentIds.has(v.id));
  const relinkTarget = new Map<string, VideoScanInput>(); // oldId -> scan input
  const consumedNewIds = new Set<string>();

  for (const [assetId, entry] of collected) {
    if (existingById.has(assetId)) {
      continue;
    }
    const scan = assetToScanInput(
      entry.asset,
      entry.albumId ?? UNSORTED_FOLDER_ID,
    );
    const match = matchNewAssetToMissing(
      {
        filename: scan.filename,
        durationMs: scan.duration_ms,
        width: scan.width,
        height: scan.height,
      },
      missingCandidates.filter((row) => !relinkTarget.has(row.id)),
    );
    if (match) {
      relinkTarget.set(match.id, scan);
      consumedNewIds.add(assetId);
    }
  }

  for (const [assetId, entry] of collected) {
    if (consumedNewIds.has(assetId)) {
      continue;
    }
    const scan = assetToScanInput(
      entry.asset,
      entry.albumId ?? UNSORTED_FOLDER_ID,
    );
    const current = existingById.get(assetId);
    if (!current) {
      inserts.push(scan);
      continue;
    }
    const changed =
      current.uri !== scan.uri ||
      current.folder_id !== scan.folder_id ||
      current.duration_ms !== scan.duration_ms ||
      current.width !== scan.width ||
      current.height !== scan.height ||
      current.file_modified_at !== scan.file_modified_at;
    if (changed) {
      updates.push(scan);
    }
  }

  // Rows that disappeared now (previously present) -> is_missing = 1.
  const newlyMissing = existing
    .filter((v) => !presentIds.has(v.id) && v.is_missing === 0 && !relinkTarget.has(v.id))
    .map((v) => v.id);

  await foldersRepo.upsertFolders(db, folderInputs);
  await videosRepo.applySync(db, { inserts, updates, missingIds: newlyMissing });
  for (const [oldId, scan] of relinkTarget) {
    await videosRepo.relinkMove(db, oldId, scan);
  }

  // Reload everything (<= 1000 rows) and publish to the store once.
  const [allVideos, allFolders] = await Promise.all([
    videosRepo.getAllVideos(db),
    foldersRepo.getAllFolders(db),
  ]);
  libraryStore.getState().applySyncResult({ videos: allVideos, folders: allFolders });

  const now = Date.now();
  await setSetting(db, SETTINGS_KEYS.lastSyncAt, String(now));
  libraryStore.getState().setLastSyncAt(now);

  return {
    added: inserts.length,
    updated: updates.length,
    missing: newlyMissing.length,
    relinked: relinkTarget.size,
  };
}

export type SyncOptions = {
  manual?: boolean;
  onProgress?: (found: number) => void;
};

/**
 * Runs a sync under a mutex. If a sync is already running, schedules exactly
 * one follow-up run and returns null immediately.
 */
export async function syncLibrary(options: SyncOptions = {}): Promise<SyncResult | null> {
  if (!(await hasVideoPermission())) {
    return null;
  }
  if (syncing) {
    followUpRequested = true;
    return null;
  }
  syncing = true;
  libraryStore.getState().setSyncing(true);
  libraryStore.getState().setSyncProgress(0);
  let result: SyncResult | null = null;
  try {
    result = await runSync((found) => {
      libraryStore.getState().setSyncProgress(found);
      options.onProgress?.(found);
    });
  } catch (error) {
    if (__DEV__) {
      console.warn('[mediaSync] failed', error);
    }
  } finally {
    syncing = false;
    libraryStore.getState().setSyncing(false);
    libraryStore.getState().setSyncProgress(null);
    if (followUpRequested) {
      followUpRequested = false;
      setTimeout(() => {
        void syncLibrary();
      }, 250);
    }
  }
  return result;
}

/** Registers app-start / foreground / gallery-change triggers once. */
export function startSyncListeners(): void {
  if (listenersStarted) {
    return;
  }
  listenersStarted = true;

  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      void syncLibrary();
    }
  });

  MediaLibrary.addListener(() => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void syncLibrary();
    }, LISTENER_DEBOUNCE_MS);
  });

  void syncLibrary();
}

/** Only for tests. */
export function isSyncRunning(): boolean {
  return syncing;
}

export type { VideoRow };
