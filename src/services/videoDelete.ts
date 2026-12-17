import { openDatabase } from '../data/db';
import { toError } from '../domain/toError';
import * as videosRepo from '../data/videosRepo';
import { getGalleryLeaks, removeGalleryLeaks } from '../data/leakRepo';
import { libraryStore } from '../state/libraryStore';
import { hasAllFilesAccess, hasVideoPermission } from './permissions';
import { deleteFromGallery, isOnExternalRoot, privateFileExists } from './privateStore';
import { appendErrorLog } from '../ui/errorLog';
import { dropEncryptedThumb } from './encryptedThumbs';
import type { TrashItem } from '../domain/trash';
import { trashGalleryVideo, trashPrivateVideo, undoTrashItem } from './trash';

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

/** L13 (review) — what a delete REALLY did, so a toast never reports the size
 *  of the selection: `deleted` videos went to the trash, `total` were asked
 *  for. Anything not deleted is still on the device, untouched. */
export type DeleteResult = { outcome: DeleteOutcome; deleted: number; total: number };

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
  return (await deleteVideosCounted(videoIds, onProgress)).outcome;
}

/** Same delete, reporting how many videos were actually moved to the trash.
 *  Ids that are not in the library are skipped and not counted. */
export async function deleteVideosCounted(
  videoIds: string[],
  onProgress?: DeleteProgress,
): Promise<DeleteResult> {
  // `total` counts only ids that resolve to a library video; a stale id in the
  // selection is skipped below and must not make a clean delete read as partial.
  let asked = 0;
  const result = (outcome: DeleteOutcome, deleted: number): DeleteResult => ({
    outcome,
    deleted,
    total: asked,
  });
  if (videoIds.length === 0) {
    return result('ok', 0);
  }
  const videos = libraryStore.getState().videos;
  const galleryIds: string[] = [];
  const privateIds: string[] = [];
  for (const id of videoIds) {
    const v = videos.get(id);
    if (!v) {
      continue;
    }
    asked += 1;
    if (v.storage === 'private') {
      privateIds.push(id);
    } else {
      galleryIds.push(id);
    }
  }
  if (privateIds.length === 0 && galleryIds.length === 0) {
    return result('ok', 0);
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

  // Prompt 3 — nothing is destroyed before a safe copy sits in the trash.
  // A gallery video whose copy fails is NOT deleted (never lose a video).
  const now = Date.now();
  const trashedGallery: TrashItem[] = [];
  const keptGallery: string[] = [];
  let trashFailed = false;
  for (const id of galleryIds) {
    const v = videos.get(id);
    if (!v) {
      continue;
    }
    try {
      trashedGallery.push(await trashGalleryVideo(v, now));
      keptGallery.push(id);
    } catch (error) {
      trashFailed = true;
      const err = toError(error);
      appendErrorLog({
        message: `[videoDelete] trash copy failed for ${id}, not deleting: ${err.message}`,
        stack: err.stack,
        at: now,
      });
    }
  }
  galleryIds.length = 0;
  galleryIds.push(...keptGallery);

  const galleryTargets = Array.from(new Set([...galleryIds, ...leakedAssetIds]));
  if (galleryTargets.length > 0) {
    if (!(await hasVideoPermission())) {
      for (const item of trashedGallery) {
        await undoTrashItem(item);
      }
      return result('denied', 0);
    }
    try {
      // Verified delete: refuses to resolve while any target is still alive
      // in MediaStore (the v3.2 root fix for "deleted videos reappearing").
      // The dialog itself is lock-guarded inside deleteFromGallery.
      await deleteFromGallery(galleryTargets);
    } catch (error) {
      const err = toError(error);
      appendErrorLog({
        message: `[videoDelete] gallery delete denied/failed: ${err.message}`,
        stack: err.stack,
        at: Date.now(),
      });
      // The system dialog was cancelled/denied — nothing was deleted.
      for (const item of trashedGallery) {
        await undoTrashItem(item);
      }
      return result('denied', 0);
    }
  }

  // Private files MOVE into the trash (no second copy); one that cannot be
  // moved stays where it is and is not deleted.
  const trashedPrivate: TrashItem[] = [];
  const movedPrivateIds: string[] = [];
  for (const id of privateIds) {
    const v = videos.get(id);
    if (!v) {
      continue;
    }
    // 8.3.0 — an encrypted blob can live on the shared volume. When the
    // «All files access» grant is revoked (or the volume is gone) the file can
    // be neither read nor moved, so the delete FAILS LOUDLY here: a row is
    // never marked permanently missing while its blob is still on the phone.
    if (!hasAllFilesAccess() && (await isOnExternalRoot(v.uri))) {
      appendErrorLog({
        message: `[videoDelete] refused: ${id} lives outside the sandbox and «All files access» is off`,
        at: Date.now(),
      });
      for (const item of trashedPrivate) {
        await undoTrashItem(item);
      }
      return result('error', 0);
    }
    if (!privateFileExists(v.uri)) {
      appendErrorLog({
        message: `[videoDelete] refused: the file of ${id} is not readable, nothing is marked missing`,
        at: Date.now(),
      });
      for (const item of trashedPrivate) {
        await undoTrashItem(item);
      }
      return result('error', 0);
    }
    try {
      trashedPrivate.push(await trashPrivateVideo(v, now));
      movedPrivateIds.push(id);
    } catch (error) {
      trashFailed = true;
      const err = toError(error);
      appendErrorLog({
        message: `[videoDelete] trash move failed for ${id}, not deleting: ${err.message}`,
        stack: err.stack,
        at: now,
      });
    }
  }

  const missingIds = [...movedPrivateIds, ...galleryIds, ...leakedRowIds];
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
    const err = toError(error);
    appendErrorLog({
      message: `[videoDelete] mark-missing transaction failed: ${err.message}`,
      stack: err.stack,
      at: Date.now(),
    });
    // The files are safe in the trash (rows exist); put private ones back.
    for (const item of trashedPrivate) {
      await undoTrashItem(item);
    }
    return result('error', 0);
  }
  // The files already sit in the trash (7 days); nothing is unlinked here.
  libraryStore.getState().markVideosMissing(missingIds);
  // The stored ENCRYPTED thumbnails of the deleted rows go too: the rows
  // are missing now, and a leftover frame would be a still of a "deleted"
  // video. (A trash RESTORE regenerates the thumb on first playback.)
  for (const id of missingIds) {
    dropEncryptedThumb(id);
  }
  // Parked originals are NOT touched here: the video sits in the trash for
  // 7 days and can be restored. The hold sweep keeps the held files of every
  // trashed video; the trash purge (deleteForever) discards them for good.
  if (leakedAssetIds.length > 0 || privateIds.length > 0) {
    await removeGalleryLeaks(db, {
      assetIds: leakedAssetIds,
      videoIds: movedPrivateIds,
    });
  }
  const deletedCount = movedPrivateIds.length + galleryIds.length;
  return result(trashFailed ? 'error' : 'ok', deletedCount);
}
