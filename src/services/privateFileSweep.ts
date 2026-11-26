import { File } from 'expo-file-system';
import { toError } from '../domain/toError';
import { openDatabase } from '../data/db';
import * as videosRepo from '../data/videosRepo';
import { findOrphanPrivateFiles } from '../domain/orphans';
import { privateDirIfExisting, type PrivateArea } from './privateStore';
import { holdFile } from './originalHold';
import { appendErrorLog } from '../ui/errorLog';

/**
 * v3.3 — orphan sweep for the private areas.
 *
 * Files inside myreels-downloads / myreels-vault / myreels-private that NO
 * library row references can never be reached again (a hide rolled back
 * between copy and cleanup, a download whose row insert died, an old
 * migration leftover). They are unlinked silently at boot; files written
 * inside the grace window (or with an unreadable mtime) are never touched —
 * their row may be mid-insert right now. Pure selection logic lives in
 * domain/orphans.ts and is unit-tested; this module is the file plumbing.
 */

const AREAS: PrivateArea[] = ['downloads', 'vault', 'private'];

/** Deletes unreferenced private files. Best effort; returns the count. */
export async function sweepOrphanPrivateFiles(): Promise<number> {
  let referenced: Set<string>;
  try {
    const db = await openDatabase();
    const rows = await videosRepo.getAllVideos(db);
    referenced = new Set(rows.map((r) => r.uri));
  } catch (error) {
    const err = toError(error);
    appendErrorLog({
      message: `[privateFileSweep] skipped (db unavailable): ${err.message}`,
      at: Date.now(),
    });
    return 0;
  }

  let deleted = 0;
  for (const area of AREAS) {
    try {
      const dir = privateDirIfExisting(area);
      if (!dir) {
        continue; // area never used — nothing to sweep, nothing to create
      }
      const listed = dir.list().flatMap((item) => {
        if (!(item instanceof File)) {
          return [];
        }
        return [{ uri: item.uri, ageMs: fileAgeMs(item) }];
      });
      for (const uri of findOrphanPrivateFiles(listed, referenced)) {
        // Parked, not deleted: an orphan may still be the only copy of a
        // video (the hold sweep removes it after the retention).
        if (holdFile(uri, 'orphan') != null) {
          deleted += 1;
        }
      }
    } catch (error) {
      const err = toError(error);
      appendErrorLog({
        message: `[privateFileSweep] area ${area} failed: ${err.message}`,
        at: Date.now(),
      });
    }
  }
  if (deleted > 0) {
    appendErrorLog({
      message: `[privateFileSweep] parked ${deleted} orphan private file(s) in the hold folder`,
      at: Date.now(),
    });
  }
  return deleted;
}

/** File age in ms, or null when unknowable (never swept). */
function fileAgeMs(file: File): number | null {
  try {
    const mtime = file.modificationTime ?? file.creationTime;
    if (typeof mtime === 'number' && mtime > 0) {
      return Math.max(0, Date.now() - mtime);
    }
    return null;
  } catch {
    return null;
  }
}
