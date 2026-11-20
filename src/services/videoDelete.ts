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
 *
 *  v6.10.x (تقرير المرحلة 4، V-06) — ordering + outcome hardening:
 *  - the DB transaction (markMissing) now runs FIRST and the private-file
 *    unlinks AFTER it: file-system operations cannot roll back, so a failed
 *    commit used to leave files already gone while the rows stayed alive;
 *  - a failed transaction returns 'error' (the outcome existed but was
 *    never produced — the UI could not tell a fault from a denial).
 */

type DeleteOutcome = 'ok' | 'denied' | 'error';

/** v3.0 — progress reporter for bulk deletes (drives the busy bar). */
type DeleteProgress = (done: number, total: number) => void;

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
  // v6.10.x (V-06) — DB FIRST: the missing flags are the only reversible
  // half of the delete. If the transaction fails, NOTHING has been touched
  // and the caller hears 'error' instead of a silent half-delete.
  try {
    await db.withTransactionAsync(async () => {
      for (const id of missingIds) {
        await videosRepo.markMissing(db, id);
        done += 1;
        onProgress?.(done, total);
      }
    });
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    appendErrorLog({
      message: `[videoDelete] mark-missing transaction failed: ${err.message}`,
      stack: err.stack,
      at: Date.now(),
    });
    return 'error';
  }
  // ...THEN the irreversible half, one row at a time: only sandbox files of
  // rows whose flags actually committed. deletePrivateFile swallows its own
  // errors (logged there) — the row is already missing, so a stray file is
  // orphaned disk space, never a lie about a live video.
  for (const id of missingIds) {
    const v = videos.get(id);
    if (v && v.storage === 'private') {
      deletePrivateFile(v.uri);
    }
  }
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
function dayKey(ts: number = Date.now()): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

type DailyCleanupResult = {
  ran: boolean;
  deleted: number;
  outcome: DeleteOutcome | 'off' | 'already-done' | 'no-videos';
};

/**
 * Daily auto-delete: on the FIRST app open of each day, delete every
 * fully-watched (is_seen = 1) file from the device. Off by default and
 * gated by the explicit settings toggle.
 *
 * v6.10.x (تقرير المرحلة 4، V-06) — two hardenings:
 * - PRIVATE rows (the hidden vault, app-only videos, private downloads) are
 *   EXCLUDED from the silent auto-delete: only gallery files go, through
 *   the one system dialog; a vault video is the user's explicit private
 *   property and must never vanish without a per-file confirmation.
 * - the day key is recorded only AFTER a settled 'ok'/'no-videos' outcome.
 *   It used to be written up front, so a denied dialog (or a failed delete)
 *   suppressed the cleanup for a whole day. Re-prompting on the next open
 *   is the safer behavior (the report's accepted side effect).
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

  const seenIds: string[] = [];
  for (const v of libraryStore.getState().videos.values()) {
    // v6.10.x (V-06) — gallery rows only: private storage covers the hidden
    // vault, «خاص بالتطبيق» rows and private downloads; none of those may be
    // silently deleted without a per-file confirmation.
    if (v.is_missing === 0 && v.is_seen === 1 && v.storage !== 'private') {
      seenIds.push(v.id);
    }
  }
  if (seenIds.length === 0) {
    await setSetting(db, SETTINGS_KEYS.lastDailyDeleteAt, today);
    return { ran: true, deleted: 0, outcome: 'no-videos' };
  }
  const outcome = await deleteVideosFromDevice(seenIds);
  if (outcome === 'ok') {
    await setSetting(db, SETTINGS_KEYS.lastDailyDeleteAt, today);
  }
  return { ran: true, deleted: outcome === 'ok' ? seenIds.length : 0, outcome };
}
