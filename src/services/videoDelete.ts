import { openDatabase } from '../data/db';
import * as videosRepo from '../data/videosRepo';
import { SETTINGS_KEYS, getSetting, setSetting } from '../data/settingsRepo';
import { getGalleryLeaks, removeGalleryLeaks } from '../data/leakRepo';
import { libraryStore } from '../state/libraryStore';
import { useSettingsStore } from '../state/settingsStore';
import { hasVideoPermission } from './permissions';
import { deleteFromGallery, deletePrivateFile } from './privateStore';
import { appendErrorLog } from '../ui/errorLog';

/**
 * v2.2 — deleting video FILES from the device.
 *
 * Deletion policy: the FILE leaves the device; the library ROW survives as
 * is_missing = 1 (the same rule sync uses for vanished files), so likes,
 * comments and watch state are never lost by a deletion.
 *
 * v2.4: PRIVATE files (downloads + vault) are deleted straight from the app
 * sandbox — no system dialog. GALLERY files still go through
 * deleteFromGallery: Android 13+ routes it through the system confirm
 * dialog, and a denial throws, which maps to the 'denied' outcome (nothing
 * was deleted, so nothing is marked missing).
 *
 * v3.2 — two root fixes:
 *  1. The gallery delete is VERIFIED now (deleteFromGallery throws unless
 *     MediaStore confirms) — a silent `false` used to leave files alive
 *     while the rows went missing: "deleted" videos reappearing later.
 *  2. A PRIVATE row's ORIGINAL may still be alive in the gallery (leak
 *     registry — a batch delete once failed silently). Deleting the video
 *     now deletes that original too, in the SAME single system dialog, and
 *     the gallery part runs FIRST: a denial then deletes nothing at all.
 */

export type DeleteOutcome = 'ok' | 'denied' | 'error';

/** v3.0 — progress reporter for bulk deletes (drives the busy bar). */
export type DeleteProgress = (done: number, total: number) => void;

/** Deletes the files of the given video ids from the device.
 *  v3.0: `onProgress` reports (done, total) so the UI can show live progress;
 *  the missing-flag writes are wrapped in ONE transaction (a 20-file batch
 *  commits once instead of 20 times).
 *  v3.2: leaked originals of private rows are deleted in the same batch, and
 *  the (single) system dialog runs BEFORE any file is touched. */
export async function deleteVideosFromDevice(
  videoIds: string[],
  onProgress?: DeleteProgress,
): Promise<DeleteOutcome> {
  if (videoIds.length === 0) {
    return 'ok';
  }
  const videos = libraryStore.getState().videos;
  const galleryIds: string[] = [];
  const privateIds: string[] = [];
  for (const id of videoIds) {
    const v = videos.get(id);
    if (!v) {
      continue;
    }
    if (v.storage === 'private') {
      privateIds.push(id);
    } else {
      galleryIds.push(id);
    }
  }
  if (privateIds.length === 0 && galleryIds.length === 0) {
    return 'ok';
  }

  const db = await openDatabase();

  // v3.2 — leaked originals belonging to the private rows being deleted:
  // the sandbox copy is about to go, so the exposed original must go too.
  const leakedAssetIds: string[] = [];
  if (privateIds.length > 0) {
    const privateIdSet = new Set(privateIds);
    for (const leak of await getGalleryLeaks(db)) {
      if (privateIdSet.has(leak.videoId)) {
        leakedAssetIds.push(leak.assetId);
      }
    }
  }
  // A leaked asset may itself own a gallery row in the DB (the duplicate
  // row bug) — that row must go missing with everything else.
  const leakedRowIds = leakedAssetIds.filter((assetId) => videos.has(assetId));

  const galleryTargets = Array.from(new Set([...galleryIds, ...leakedAssetIds]));
  if (galleryTargets.length > 0) {
    if (!(await hasVideoPermission())) {
      return 'denied';
    }
    try {
      // Verified delete: refuses to resolve while any target is still alive
      // in MediaStore (the v3.2 root fix for "deleted videos reappearing").
      // The dialog itself is lock-guarded inside deleteFromGallery.
      await deleteFromGallery(galleryTargets);
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      appendErrorLog({
        message: `[videoDelete] gallery delete denied/failed: ${err.message}`,
        stack: err.stack,
        at: Date.now(),
      });
      // The system dialog was cancelled/denied — nothing was deleted.
      return 'denied';
    }
  }

  const missingIds = [...privateIds, ...galleryIds, ...leakedRowIds];
  const total = missingIds.length;
  let done = 0;
  await db.withTransactionAsync(async () => {
    for (const id of missingIds) {
      const v = videos.get(id);
      if (v && v.storage === 'private') {
        deletePrivateFile(v.uri);
      }
      await videosRepo.markMissing(db, id);
      done += 1;
      onProgress?.(done, total);
    }
  });
  libraryStore.getState().markVideosMissing(missingIds);
  if (leakedAssetIds.length > 0 || privateIds.length > 0) {
    await removeGalleryLeaks(db, {
      assetIds: leakedAssetIds,
      videoIds: privateIds,
    });
  }
  return 'ok';
}

/** Local-calendar day key, e.g. "2026-1-30" — "daily" means a NEW day key. */
export function dayKey(ts: number = Date.now()): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export type DailyCleanupResult = {
  ran: boolean;
  deleted: number;
  outcome: DeleteOutcome | 'off' | 'already-done' | 'no-videos';
};

/**
 * Daily auto-delete: on the FIRST app open of each day, delete every
 * fully-watched (is_seen = 1) file from the device. Off by default and
 * gated by the explicit settings toggle; the timestamp is recorded before
 * the deletion so a denied system dialog cannot turn into a retry loop.
 */
export async function runDailyCleanupIfNeeded(): Promise<DailyCleanupResult> {
  const settings = useSettingsStore.getState();
  if (!settings.hydrated || !settings.dailyDeleteEnabled) {
    return { ran: false, deleted: 0, outcome: 'off' };
  }
  if (!(await hasVideoPermission())) {
    return { ran: false, deleted: 0, outcome: 'denied' };
  }
  const db = await openDatabase();
  const today = dayKey();
  const last = await getSetting(db, SETTINGS_KEYS.lastDailyDeleteAt);
  if (last === today) {
    return { ran: false, deleted: 0, outcome: 'already-done' };
  }
  await setSetting(db, SETTINGS_KEYS.lastDailyDeleteAt, today);

  const seenIds: string[] = [];
  for (const v of libraryStore.getState().videos.values()) {
    if (v.is_missing === 0 && v.is_seen === 1) {
      seenIds.push(v.id);
    }
  }
  if (seenIds.length === 0) {
    return { ran: true, deleted: 0, outcome: 'no-videos' };
  }
  const outcome = await deleteVideosFromDevice(seenIds);
  return { ran: true, deleted: outcome === 'ok' ? seenIds.length : 0, outcome };
}
