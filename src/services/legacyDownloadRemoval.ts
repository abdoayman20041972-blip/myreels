import { Directory, Paths } from 'expo-file-system';
import { toError } from '../domain/toError';
import { openDatabase } from '../data/db';
import { pruneOrphanWatchEvents } from '../data/videosRepo';
import { privateDirIfExisting } from './privateStore';
import { appendErrorLog } from '../ui/errorLog';

/**
 * v6.0 — one-time purge of the REMOVED download feature's leftovers.
 *
 * The download feature (link/GitHub/cobalt servers, share-in) was deleted
 * outright. Old installs may still carry:
 * - library rows in the 'downloads' folder pointing at app-private files,
 * - the app-private myreels-downloads directory (and its cache siblings
 *   myreels-download-cache / myreels-download-tmp used by the dead pipeline).
 *
 * Runs at every boot before the library hydrates; when nothing is left it is
 * a no-op. Videos the user MOVED out of the downloads folder (into the
 * vault / hidden / app-only) keep their own rows and files — only rows
 * still owned by the dead feature are removed.
 *
 * Audit F-01: ownership is decided by WHERE THE FILE LIVES, never by
 * folder_id alone. Hiding a download (or marking it «خاص بالتطبيق») moves
 * the file into myreels-vault / myreels-private but deliberately keeps
 * folder_id='downloads' — the old `WHERE folder_id = 'downloads'` predicate
 * destroyed those rows on the first v6.x boot and the orphan sweep then
 * deleted the vault file: silent, permanent loss of the user's media.
 * Proven by src/__tests__/legacyPurge.test.ts against real SQLite.
 */
export async function purgeLegacyDownloads(): Promise<number> {
  let removed = 0;
  try {
    const db = await openDatabase();
    const result = await db.runAsync(
      `DELETE FROM videos WHERE uri LIKE '%/myreels-downloads/%'`,
    );
    removed += result.changes;
    // The pseudo-folder row only dies when NOTHING references it anymore
    // (FK ON: deleting it under a surviving moved-out row would crash the
    // whole purge — and with it the directory wipe below).
    await db.runAsync(
      `DELETE FROM folders WHERE id = 'downloads' AND NOT EXISTS (SELECT 1 FROM videos WHERE folder_id = 'downloads')`,
    );
    // Audit F-04: this purge (and relinks elsewhere) can leave watch_events
    // rows pointing at deleted video ids — the table has no FK, so nothing
    // cascades. The pruner existed but was never called; boot is the place.
    await pruneOrphanWatchEvents(db);
  } catch (error) {
    const err = toError(error);
    appendErrorLog({
      message: `[legacyDownloadRemoval] db purge failed: ${err.message}`,
      at: Date.now(),
    });
    return removed;
  }

  // Wipe the dead feature's private directories (best effort).
  for (const name of ['myreels-downloads', 'myreels-download-cache', 'myreels-download-tmp']) {
    try {
      const dir = new Directory(Paths.document, name);
      if (dir.exists) {
        dir.delete();
      }
    } catch {
      // A locked/partially-deleted dir retries on the next boot — harmless.
    }
  }
  // Keep the type-level reference honest: privateDirIfExisting('downloads')
  // resolves to myreels-downloads and must now always be null after the wipe.
  void privateDirIfExisting;

  if (removed > 0) {
    appendErrorLog({
      message: `[legacyDownloadRemoval] removed ${removed} legacy download row(s)`,
      at: Date.now(),
    });
  }
  return removed;
}
