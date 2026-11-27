import { Directory, File, Paths } from 'expo-file-system';
import { openDatabase } from '../data/db';
import * as videosRepo from '../data/videosRepo';
import * as trashRepo from '../data/trashRepo';
import { decideHeld, decodeHeldId, heldFileName, heldIdFor, parseHeldName } from '../domain/originalHold';
import { ENCRYPTED_VIDEO_SUFFIX } from '../domain/videoCrypto';
import { toError } from '../domain/toError';
import { verifyEncryptedMatchesPlain } from './videoCrypto';
import { appendErrorLog } from '../ui/errorLog';
import { useLibraryStore } from '../state/libraryStore';

const HOLD_DIR = 'myreels-hold';

function holdDir(create: boolean): Directory | null {
  const dir = new Directory(Paths.document, HOLD_DIR);
  if (!dir.exists) {
    if (!create) {
      return null;
    }
    dir.create({ idempotent: true });
  }
  return dir;
}

function baseName(uri: string): string {
  return decodeURIComponent(uri.split('/').pop() ?? 'file');
}

/**
 * Parks a file in the hold folder instead of deleting it. Returns the held
 * uri, or null when it could not be parked (the caller then LEAVES the file
 * where it is). move() repoints the File object at the destination, so only
 * the destination object is used afterwards.
 */
export function holdFile(uri: string, videoId: string): string | null {
  try {
    const src = new File(uri);
    if (!src.exists) {
      return null;
    }
    const dir = holdDir(true);
    if (!dir) {
      return null;
    }
    const dst = new File(dir, heldFileName(videoId, Date.now(), baseName(uri)));
    src.moveSync(dst); // the SYNC variant: move() is async in expo-file-system 58
    return dst.exists ? dst.uri : null;
  } catch (error) {
    appendErrorLog({
      message: `[originalHold] could not park ${videoId}: ${toError(error).message}`,
      at: Date.now(),
    });
    return null;
  }
}

/**
 * 8.0.0 — the user DELETED this video: its parked originals go too. Without
 * this the sweep saw "row exists, current file gone" and restored the parked
 * plaintext, bringing a deleted video back. Call only AFTER the delete has
 * committed. Never throws; returns how many held files were removed.
 */
export function discardHeldFor(videoId: string): number {
  let removed = 0;
  try {
    const dir = holdDir(false);
    if (!dir) {
      return 0;
    }
    const wanted = heldIdFor(videoId);
    for (const item of dir.list()) {
      if (!(item instanceof File)) {
        continue;
      }
      const parsed = parseHeldName(baseName(item.uri));
      if (!parsed || parsed.videoId !== wanted) {
        continue;
      }
      try {
        item.delete();
        removed += 1;
      } catch (error) {
        appendErrorLog({
          message: `[originalHold] could not discard a held file of a deleted video: ${toError(error).message}`,
          at: Date.now(),
        });
      }
    }
  } catch (error) {
    appendErrorLog({
      message: `[originalHold] discard failed: ${toError(error).message}`,
      at: Date.now(),
    });
  }
  return removed;
}

type HeldParsed = { videoId: string; filename: string };

async function safeToDiscard(
  db: Awaited<ReturnType<typeof openDatabase>>,
  held: File,
  parsed: HeldParsed,
  trashedIds: ReadonlySet<string>,
  row: Awaited<ReturnType<typeof videosRepo.getVideoById>>,
): Promise<boolean> {
  try {
    if (!row) {
      // Nothing to compare with. A parked orphan is deleted only while the
      // library has rows (an empty/reset database must never lead to it).
      // Never unverified: needs a non-empty library, and the video must not
      // be in the trash (a trashed video can still be restored).
      if (trashedIds.has(parsed.videoId)) {
        return false;
      }
      return (await videosRepo.getAllVideos(db)).length > 0;
    }
    if (row.storage !== 'private') {
      return false;
    }
    const heldIsEncrypted = parsed.filename.endsWith(ENCRYPTED_VIDEO_SUFFIX);
    const rowIsEncrypted = row.is_encrypted === 1;
    if (heldIsEncrypted === rowIsEncrypted) {
      return false; // cannot be compared: keep
    }
    const encUri = heldIsEncrypted ? held.uri : row.uri;
    const plainUri = heldIsEncrypted ? row.uri : held.uri;
    await verifyEncryptedMatchesPlain(encUri, plainUri);
    return true;
  } catch (error) {
    appendErrorLog({
      message: `[originalHold] kept a held file, could not verify it: ${toError(error).message}`,
      at: Date.now(),
    });
    return false;
  }
}

/**
 * Boot sweep: delete held files only when their video's converted file is
 * alive and the retention passed; restore a held file whose converted file
 * vanished. Anything unreadable is kept. Returns the counts.
 */
export async function sweepHeldOriginals(): Promise<{ restored: number; deleted: number }> {
  const out = { restored: 0, deleted: 0 };
  const dir = holdDir(false);
  if (!dir) {
    return out;
  }
  let db;
  try {
    db = await openDatabase();
  } catch {
    return out; // no database answer = keep everything
  }
  // 8.0.0 — videos the user deleted (they sit in the trash): never restored.
  // If the trash cannot be read, nothing is restored or deleted at all.
  let trashedIds: Set<string>;
  try {
    trashedIds = new Set((await trashRepo.getTrashItems(db)).map((t) => heldIdFor(t.video_id)));
  } catch {
    return out;
  }
  for (const item of dir.list()) {
    if (!(item instanceof File)) {
      continue;
    }
    try {
      const parsed = parseHeldName(baseName(item.uri));
      if (!parsed) {
        continue; // unknown file: never touched
      }
      const row = await videosRepo.getVideoById(db, decodeHeldId(parsed.videoId));
      let current: { currentFileExists: boolean } | null = null;
      if (row && row.storage === 'private') {
        current = { currentFileExists: new File(row.uri).exists };
      }
      const decision = decideHeld({
        now: Date.now(),
        heldAt: parsed.heldAt,
        row: current,
        trashed: trashedIds.has(parsed.videoId),
      });
      if (decision === 'delete') {
        // 8.0.0 — fail safe: a held file is deleted only when the file that
        // replaced it is PROVEN to hold the same video. Any doubt keeps it.
        if (!(await safeToDiscard(db, item, parsed, trashedIds, row))) {
          continue;
        }
        item.delete();
        out.deleted += 1;
      } else if (decision === 'restore' && row) {
        const target = new File(
          new Directory(Paths.document, 'myreels-private'),
          `${parsed.videoId}-restored-${parsed.filename}`,
        );
        await item.move(target);
        if (target.exists) {
          await videosRepo.restoreRowFile(db, row.id, {
            uri: target.uri,
            isEncrypted: parsed.filename.endsWith(ENCRYPTED_VIDEO_SUFFIX),
          });
          out.restored += 1;
        }
      }
    } catch (error) {
      appendErrorLog({
        message: `[originalHold] sweep step failed: ${toError(error).message}`,
        at: Date.now(),
      });
    }
  }
  if (out.restored > 0) {
    await useLibraryStore.getState().hydrate();
  }
  return out;
}
