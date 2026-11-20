import { openDatabase } from '../data/db';
import { toError } from '../domain/toError';
import * as videosRepo from '../data/videosRepo';
import { SETTINGS_KEYS, getSetting, setSetting } from '../data/settingsRepo';
import { getGalleryLeaks, removeGalleryLeaks } from '../data/leakRepo';
import { deleteFromGallery } from './privateStore';
import { hasVideoPermission } from './permissions';
import { appendErrorLog } from '../ui/errorLog';

/**
 * v3.2 — the pending-delete journal (root fix for the process-death hole).
 *
 * Bulk moves copy each gallery file into the sandbox, flip the row to private
 * and only THEN delete the originals with ONE system dialog. The Android 13+
 * dialog "backgrounds" the app for a moment — if the process dies right
 * there, the rows are already private but the originals are still alive in
 * the gallery: a silent, permanent privacy leak. The journal closes the hole:
 *
 *   copy → convert → JOURNAL → … → delete originals → UN-JOURNAL
 *
 * Whatever is still journaled at boot belongs to an interrupted batch whose
 * sandbox copies exist, so boot recovery can safely finish the delete (one
 * guarded system dialog at most). A denial keeps the journal for the next
 * boot; the sync leak-guard banner is the visible backstop meanwhile.
 */

type PendingGalleryDelete = {
  /** Video row id (== the original MediaStore asset id). */
  id: string;
  /** Pre-move gallery uri / filename (rollback + diagnostics). */
  uri: string;
  filename: string;
  folderId: string;
  isHidden: boolean;
};

async function readPending(): Promise<PendingGalleryDelete[]> {
  const db = await openDatabase();
  const raw = await getSetting(db, SETTINGS_KEYS.pendingGalleryDeletes);
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (e): e is PendingGalleryDelete =>
        e != null &&
        typeof e === 'object' &&
        typeof e.id === 'string' &&
        typeof e.uri === 'string' &&
        typeof e.filename === 'string',
    );
  } catch {
    return [];
  }
}

/** Adds entries to the journal (idempotent by id). Call AFTER the row is
 *  converted to private — a journaled id must always have a sandbox copy. */
export async function journalPendingDeletes(
  entries: readonly PendingGalleryDelete[],
): Promise<void> {
  if (entries.length === 0) {
    return;
  }
  const db = await openDatabase();
  const current = await readPending();
  const known = new Set(current.map((e) => e.id));
  const merged = [...current];
  for (const e of entries) {
    if (!known.has(e.id)) {
      known.add(e.id);
      merged.push(e);
    }
  }
  await setSetting(db, SETTINGS_KEYS.pendingGalleryDeletes, JSON.stringify(merged));
}

/** Removes journaled ids (batch finished or rolled back). */
export async function removePendingDeletes(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  const db = await openDatabase();
  const remove = new Set(ids);
  const kept = (await readPending()).filter((e) => !remove.has(e.id));
  await setSetting(db, SETTINGS_KEYS.pendingGalleryDeletes, JSON.stringify(kept));
}

/** Boot recovery: finish any interrupted batch. Returns how many originals
 *  were cleaned up (0 = nothing to do / denied / no permission).
 *
 *  v6.10.x (تقرير المرحلة 4، V-06) — closing the bookkeeping hole: a
 *  recovered batch used to leave its `gallery_leaks` records and any
 *  duplicate gallery rows behind (the same cleanup videoDelete does after
 *  a delete never ran here). Related leak assets (fingerprint matches on
 *  the recovered rows) join the SAME system dialog, then leak records and
 *  duplicate rows are settled together with the journal. */
export async function recoverPendingGalleryDeletes(): Promise<number> {
  let entries: PendingGalleryDelete[];
  try {
    entries = await readPending();
  } catch {
    return 0;
  }
  if (entries.length === 0) {
    return 0;
  }
  const db = await openDatabase();
  // Only entries whose row is CURRENTLY private are ours to finish — a row
  // that rolled back to the gallery owns its live original.
  const valid: PendingGalleryDelete[] = [];
  for (const e of entries) {
    try {
      const row = await videosRepo.getVideoById(db, e.id);
      if (row && row.storage === 'private') {
        valid.push(e);
      }
    } catch {
      /* skip unreadable rows */
    }
  }
  if (valid.length === 0) {
    await setSetting(db, SETTINGS_KEYS.pendingGalleryDeletes, '[]');
    return 0;
  }
  if (!(await hasVideoPermission())) {
    return 0; // retry next boot
  }
  // v6.10.x (V-06) — the originals about to go include any OTHER gallery
  // copies the leak registry holds for these rows (fingerprint matches),
  // exactly like videoDelete does for private rows being deleted.
  const validIds = valid.map((e) => e.id);
  const validIdSet = new Set(validIds);
  const relatedLeakAssets: string[] = [];
  for (const leak of await getGalleryLeaks(db)) {
    if (validIdSet.has(leak.videoId) && !validIdSet.has(leak.assetId)) {
      relatedLeakAssets.push(leak.assetId);
    }
  }
  const deletedAssets = [...validIds, ...relatedLeakAssets];
  try {
    await deleteFromGallery(deletedAssets);
  } catch (error) {
    const err = toError(error);
    appendErrorLog({
      message: `[deleteRecovery] batch completion denied/failed: ${err.message}`,
      at: Date.now(),
    });
    return 0; // keep the journal — the next boot asks again
  }
  // v6.10.x (V-06) — duplicate gallery rows keyed by the deleted assets go
  // missing with their originals (the duplicate-row bug's leftovers).
  for (const assetId of deletedAssets) {
    try {
      const row = await videosRepo.getVideoById(db, assetId);
      if (row && row.storage === 'gallery') {
        await videosRepo.markMissing(db, assetId);
      }
    } catch {
      /* skip unreadable rows */
    }
  }
  await removeGalleryLeaks(db, { assetIds: deletedAssets, videoIds: validIds });
  await removePendingDeletes(validIds);
  return valid.length;
}
