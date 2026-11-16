import { Directory, Paths } from 'expo-file-system';
import { openDatabase } from '../data/db';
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
 * a no-op (one SELECT + three stat calls). Videos the user MOVED out of the
 * downloads folder (into the vault / hidden) keep their own rows and files —
 * only rows still owned by the dead feature are removed.
 */
export async function purgeLegacyDownloads(): Promise<number> {
  let removed = 0;
  try {
    const db = await openDatabase();
    const result = await db.runAsync("DELETE FROM videos WHERE folder_id = 'downloads'");
    removed += result.changes;
    if (result.changes > 0) {
      await db.runAsync("DELETE FROM folders WHERE id = 'downloads'");
    }
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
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
