import { openDatabase } from '../data/db';
import { toError } from '../domain/toError';
import * as videosRepo from '../data/videosRepo';
import * as trashRepo from '../data/trashRepo';
import { getSetting, setSetting } from '../data/settingsRepo';
import { areaFromUri, clockLooksJumped, expiredTrashItems, type TrashItem } from '../domain/trash';
import { useLibraryStore } from '../state/libraryStore';
import type { VideoRow } from '../data/types';
import {
  copyGalleryFileToPrivate,
  deletePrivateFile,
  moveWithinPrivate,
  privateFileExists,
} from './privateStore';
import { appendErrorLog } from '../ui/errorLog';
import { dropEncryptedThumb } from './encryptedThumbs';
import { discardHeldFor } from './originalHold';

/**
 * Prompt 3 — the in-app trash (7 days).
 *
 * A deleted video's FILE is kept inside the app sandbox (myreels-trash) and
 * recorded in trash_items; the library row keeps its is_missing = 1 state as
 * before, so likes/notes/watch state are never lost. Gallery files are COPIED
 * in before the system delete (so they briefly take space twice, until the
 * trash is emptied or expires); private files are MOVED (no extra space).
 *
 * Restoring puts the file back in the app: a private video returns to the
 * area it came from; a gallery video returns as an app-only video in its
 * original folder (writing back into MediaStore silently is not possible
 * without a new asset id; the existing "move to gallery" action does that).
 */

function logFail(where: string, error: unknown): void {
  const err = toError(error);
  appendErrorLog({ message: `[trash] ${where}: ${err.message}`, stack: err.stack, at: Date.now() });
}

/** Copies a gallery video into the trash and records it. Throws on failure
 *  (the caller then must NOT delete the original). */
export async function trashGalleryVideo(v: VideoRow, now: number): Promise<TrashItem> {
  const copied = await copyGalleryFileToPrivate(v.id, v.filename, 'trash', v.uri);
  const item: TrashItem = {
    video_id: v.id,
    trash_uri: copied.uri,
    filename: v.filename,
    original_storage: 'gallery',
    original_uri: v.uri,
    size_bytes: v.size_bytes ?? null,
    deleted_at: now,
  };
  try {
    const db = await openDatabase();
    await trashRepo.insertTrashItem(db, item);
  } catch (error) {
    deletePrivateFile(copied.uri);
    throw error;
  }
  return item;
}

/** Moves a private video's file into the trash and records it. On failure
 *  the file is back where it was and this throws. */
export async function trashPrivateVideo(v: VideoRow, now: number): Promise<TrashItem> {
  const moved = await moveWithinPrivate(v.uri, v.filename, 'trash');
  const item: TrashItem = {
    video_id: v.id,
    trash_uri: moved.uri,
    filename: v.filename,
    original_storage: 'private',
    original_uri: v.uri,
    size_bytes: v.size_bytes ?? null,
    deleted_at: now,
  };
  try {
    const db = await openDatabase();
    await trashRepo.insertTrashItem(db, item);
  } catch (error) {
    await undoTrashItem(item);
    throw error;
  }
  return item;
}

/** Rolls back a trash entry: a private file goes back to its place, a gallery
 *  copy is just deleted (the original was never removed). */
export async function undoTrashItem(item: TrashItem): Promise<void> {
  try {
    if (item.original_storage === 'private') {
      await moveWithinPrivate(item.trash_uri, item.filename, areaFromUri(item.original_uri));
    } else {
      deletePrivateFile(item.trash_uri);
    }
  } catch (error) {
    logFail('undo failed (file kept in trash)', error);
    return; // keep the DB row: the file is still recoverable from the trash
  }
  try {
    const db = await openDatabase();
    await trashRepo.removeTrashItem(db, item.video_id);
  } catch (error) {
    logFail('undo row removal failed', error);
  }
}

export async function listTrash(): Promise<TrashItem[]> {
  const db = await openDatabase();
  return trashRepo.getTrashItems(db);
}

type RestoreOutcome = 'ok' | 'error';

/** Brings a trashed video back (see the module note for where it lands). */
export async function restoreFromTrash(item: TrashItem): Promise<RestoreOutcome> {
  try {
    const db = await openDatabase();
    const row = await videosRepo.getVideoById(db, item.video_id);
    if (!row || !privateFileExists(item.trash_uri)) {
      return 'error';
    }
    const area = item.original_storage === 'private' ? areaFromUri(item.original_uri) : 'private';
    const moved = await moveWithinPrivate(item.trash_uri, item.filename, area);
    try {
      await videosRepo.convertToPrivate(db, row.id, {
        uri: moved.uri,
        filename: moved.filename,
        hidden: item.original_storage === 'private' ? row.is_hidden === 1 : false,
        appOnly: item.original_storage === 'gallery' ? true : row.is_private === 1,
      });
      await videosRepo.setMissingState(db, row.id, false);
      await trashRepo.removeTrashItem(db, row.id);
    } catch (error) {
      // DB failed after the move: put the file back in the trash, row intact.
      await moveWithinPrivate(moved.uri, item.filename, 'trash').catch(() => undefined);
      throw error;
    }
    await useLibraryStore.getState().hydrate();
    return 'ok';
  } catch (error) {
    logFail('restore failed', error);
    return 'error';
  }
}

/** Deletes one trashed video for good. */
export async function deleteForever(item: TrashItem): Promise<void> {
  // Row first: if the DB write fails nothing was lost (the file is still
  // there and the item stays listed); the reverse order could leave a listed
  // item whose file is already gone.
  const db = await openDatabase();
  await trashRepo.removeTrashItem(db, item.video_id);
  deletePrivateFile(item.trash_uri);
  // The stored encrypted thumbnail dies with the file (no restore path past
  // this point — a leftover frame would be a still of a purged video).
  dropEncryptedThumb(item.video_id);
  // 8.0.0 — and any parked original of it (see videoDelete): a purged video
  // must not be restorable by the hold sweep afterwards.
  discardHeldFor(item.video_id);
}

/** Empties the whole trash. Returns how many were removed. */
export async function emptyTrash(): Promise<number> {
  const items = await listTrash();
  for (const item of items) {
    await deleteForever(item);
  }
  return items.length;
}

/** L12 — the last launch's wall-clock reading (settings key, no schema change). */
const PURGE_CLOCK_KEY = 'trash_purge_clock';

/**
 * Boot task: purge what is older than 7 days.
 *
 * L12 (review) — the 7 days are measured with Date.now(), which the user (or a
 * bad NTP sync) can move. One forward jump made every item look expired and
 * this purge deleted the whole trash at boot. The wall clock is now compared
 * with the previous launch's reading: when the step is not plausible the purge
 * SKIPS this launch instead of deleting. Skipping costs one launch; deleting
 * early cannot be undone. The reading is still recorded, so a genuine long
 * absence purges normally from the next launch on.
 */
export async function purgeExpiredTrash(now: number = Date.now()): Promise<number> {
  try {
    const db = await openDatabase();
    if (await clockJumpedSinceLastPurge(db, now)) {
      return 0;
    }
    const expired = expiredTrashItems(await listTrash(), now);
    for (const item of expired) {
      await deleteForever(item);
    }
    return expired.length;
  } catch (error) {
    logFail('purge failed', error);
    return 0;
  }
}

/** Records this launch's reading and answers whether the clock jumped since the
 *  last one. Full-review fix 6 — a bookkeeping failure now SKIPS the purge:
 *  with no trustworthy previous reading there is no way to tell a real 7-day
 *  gap from a moved clock, and a wrong purge is irreversible. Skipping costs
 *  one launch. */
async function clockJumpedSinceLastPurge(
  db: Awaited<ReturnType<typeof openDatabase>>,
  now: number,
): Promise<boolean> {
  try {
    const last = Number(await getSetting(db, PURGE_CLOCK_KEY, '0'));
    await setSetting(db, PURGE_CLOCK_KEY, String(now));
    if (!clockLooksJumped(last, now)) {
      return false;
    }
    appendErrorLog({
      message: `[trash] purge skipped: the clock moved ${Math.round((now - last) / 1000)}s since the last check`,
      at: now,
    });
    return true;
  } catch (error) {
    logFail('clock check failed (purge skipped)', error);
    return true;
  }
}
