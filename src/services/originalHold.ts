import { Directory, File, Paths } from 'expo-file-system';
import { openDatabase } from '../data/db';
import * as videosRepo from '../data/videosRepo';
import { decideHeld, heldFileName, parseHeldName } from '../domain/originalHold';
import { ENCRYPTED_VIDEO_SUFFIX } from '../domain/videoCrypto';
import { toError } from '../domain/toError';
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
  for (const item of dir.list()) {
    if (!(item instanceof File)) {
      continue;
    }
    try {
      const parsed = parseHeldName(baseName(item.uri));
      if (!parsed) {
        continue; // unknown file: never touched
      }
      const row = await videosRepo.getVideoById(db, parsed.videoId);
      let current: { currentFileExists: boolean } | null = null;
      if (row && row.storage === 'private') {
        current = { currentFileExists: new File(row.uri).exists };
      }
      const decision = decideHeld({ now: Date.now(), heldAt: parsed.heldAt, row: current });
      if (decision === 'delete') {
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
