import { Directory, File } from 'expo-file-system';
import { toError } from '../domain/toError';
import { openDatabase } from '../data/db';
import * as videosRepo from '../data/videosRepo';
import { findOrphanPrivateFiles, orphanSweepIsSafe } from '../domain/orphans';
import { externalDirPath } from '../domain/storageRoot';
import { privateDirIfExisting, type PrivateArea } from './privateStore';
import { hasAllFilesAccess } from './permissions';
import { getMigrationState } from './storageSettings';
import { currentExternalBase } from './externalBase';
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

/** 8.0.0 — never park more than this many files in one run. */
export const MAX_PARKED_PER_RUN = 50;

let skipLogged = false;
function logSkipOnce(message: string): void {
  if (skipLogged) {
    return;
  }
  skipLogged = true; // once per app run: a permanent skip must not spam the log
  appendErrorLog({ message, at: Date.now() });
}

/** Test hook. */
export function resetSweepLogForTests(): void {
  skipLogged = false;
}

/** Deletes unreferenced private files. Best effort; returns the count. */
export async function sweepOrphanPrivateFiles(): Promise<number> {
  // 8.3.0 — DATA-SAFETY GUARD. While a migration is running, or after an
  // Option B copy-all has moved every row to the shared volume but the internal
  // originals are still there ON PURPOSE (the cleanup ledger owns them), the
  // library rows point at the NEW uris. This sweep would then read the internal
  // copies as orphans and park them in the hold folder, destroying the exact
  // rollback copies the user has not yet agreed to delete.
  let migrationStatus: string;
  try {
    migrationStatus = (await getMigrationState()).status;
  } catch {
    migrationStatus = 'running'; // cannot tell: stand down rather than risk it
  }
  if (migrationStatus === 'running' || migrationStatus === 'completed_copy_all') {
    logSkipOnce(`[privateFileSweep] skipped: storage migration is ${migrationStatus}`);
    return 0;
  }
  let referenced: Set<string>;
  let rowCount = 0;
  try {
    const db = await openDatabase();
    const rows = await videosRepo.getAllVideos(db);
    rowCount = rows.length;
    referenced = new Set(rows.map((r) => r.uri));
  } catch (error) {
    const err = toError(error);
    appendErrorLog({
      message: `[privateFileSweep] skipped (db unavailable): ${err.message}`,
      at: Date.now(),
    });
    return 0;
  }

  // Pass 1: only LIST. Nothing is parked before the whole picture is judged.
  const orphans: string[] = [];
  let listedCount = 0;
  let listFailed = false;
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
      listedCount += listed.length;
      orphans.push(...findOrphanPrivateFiles(listed, referenced));
    } catch (error) {
      const err = toError(error);
      appendErrorLog({
        message: `[privateFileSweep] area ${area} failed: ${err.message}`,
        at: Date.now(),
      });
      listFailed = true;
    }
  }
  // 8.3.0 — the external video folders are part of the picture now: after a
  // migration the rows point there, and a blob with no row is just as
  // unreachable as one in the sandbox. FAIL CLOSED: a folder that cannot be
  // listed (permission revoked, volume unmounted) aborts the run — the internal
  // files must never be judged against a half-read picture.
  const externalBase = await currentExternalBase();
  if (externalBase && hasAllFilesAccess()) {
    for (const area of ['vault', 'private'] as const) {
      try {
        const dir = new Directory(externalDirPath(externalBase, area));
        if (!dir.exists) {
          continue;
        }
        const listed = dir.list().flatMap((item) => {
          if (!(item instanceof File)) {
            return [];
          }
          return [{ uri: item.uri, ageMs: fileAgeMs(item) }];
        });
        listedCount += listed.length;
        orphans.push(...findOrphanPrivateFiles(listed, referenced));
      } catch (error) {
        const err = toError(error);
        appendErrorLog({
          message: `[privateFileSweep] external ${area} could not be listed: ${err.message}`,
          at: Date.now(),
        });
        logSkipOnce(
          '[privateFileSweep] skipped: the external folder could not be listed, so the picture is incomplete',
        );
        return 0;
      }
    }
  }
  if (listFailed) {
    logSkipOnce('[privateFileSweep] skipped: a folder could not be listed, so the picture is incomplete');
    return 0;
  }
  if (!orphanSweepIsSafe({ rowCount, listedCount, orphanCount: orphans.length })) {
    logSkipOnce(
      `[privateFileSweep] skipped: ${orphans.length} of ${listedCount} files look orphaned with ${rowCount} library rows; keeping everything`,
    );
    return 0;
  }
  let deleted = 0;
  const parked: string[] = [];
  for (const uri of orphans.slice(0, MAX_PARKED_PER_RUN)) {
    // Parked, not deleted: an orphan may still be the only copy of a
    // video (the hold sweep removes it after the retention).
    if (holdFile(uri, 'orphan') != null) {
      deleted += 1;
      // 8.3.6 — name them: «parked 2» every boot said nothing about WHICH
      // files, so the log could not answer what the hold folder was collecting.
      parked.push(uri.split('/').pop() ?? '?');
    }
  }
  if (deleted > 0) {
    const shown = parked.slice(0, 8).join(', ');
    const more = parked.length > 8 ? ` (+${parked.length - 8} more)` : '';
    appendErrorLog({
      message: `[privateFileSweep] parked ${deleted} orphan private file(s) in the hold folder: ${shown}${more}`,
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
