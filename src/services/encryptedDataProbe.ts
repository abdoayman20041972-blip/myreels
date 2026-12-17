import { Directory, File, Paths } from 'expo-file-system';
import { openDatabase } from '../data/db';
import { PRIVATE_AREAS, privateAreaDirName } from '../domain/privateAreas';
import { VAULT_KINDS, vaultDirName } from '../domain/mediaVault';
import { ENCRYPTED_SUFFIX } from '../domain/vaultCrypto';
import { ENCRYPTED_VIDEO_SUFFIX } from '../domain/videoCrypto';
import { externalDirPath } from '../domain/storageRoot';
import { hasAllFilesAccess } from './permissions';
import { getExternalRootUri } from './storageSettings';

/**
 * 8.0.0 — "could anything on this device already be sealed with the master
 * key?" Used ONLY to decide whether a missing Keystore key may be replaced.
 *
 * Fails SAFE: returns true on any doubt (a directory that cannot be listed, a
 * database that cannot answer). A false positive only blocks creating a new
 * key (the old one is kept and retried later); a false negative would orphan
 * every encrypted file.
 */

/** Folders that can hold encrypted files (flat listing): EVERY vault kind and
 *  EVERY private area, derived from their own definitions so a new one cannot
 *  be forgotten, plus the hold folder. */
export const PROBE_DIRS: readonly string[] = [
  ...VAULT_KINDS.map(vaultDirName),
  ...PRIVATE_AREAS.map(privateAreaDirName),
  'myreels-hold',
];

export async function encryptedDataMayExist(): Promise<boolean> {
  try {
    for (const name of PROBE_DIRS) {
      const dir = new Directory(Paths.document, name);
      if (!dir.exists) {
        continue;
      }
      for (const item of dir.list()) {
        if (
          item instanceof File &&
          (item.uri.endsWith(ENCRYPTED_SUFFIX) || item.uri.endsWith(ENCRYPTED_VIDEO_SUFFIX))
        ) {
          return true;
        }
      }
    }
    // 8.3.0 — encrypted blobs can live on the shared volume now. A key that
    // looks missing while every video is out there must NOT be replaced: that
    // would orphan the whole migrated library. A folder that cannot be listed
    // reads as "maybe" (true), exactly like the sandbox case.
    const externalBase = await getExternalRootUri().catch(() => null);
    if (externalBase && hasAllFilesAccess()) {
      for (const area of ['vault', 'private', 'vault-images'] as const) {
        const dir = new Directory(externalDirPath(externalBase, area));
        if (!dir.exists) {
          continue;
        }
        for (const item of dir.list()) {
          if (
            item instanceof File &&
            (item.uri.endsWith(ENCRYPTED_SUFFIX) || item.uri.endsWith(ENCRYPTED_VIDEO_SUFFIX))
          ) {
            return true;
          }
        }
      }
    }
    // Encrypted thumbnails (myreels-vthumbs) are NOT counted on their own: a
    // stray one with no encrypted video would block new encryption forever.
    // A thumb that belongs to a live encrypted video is covered by that
    // video's row; photo thumbs (.thumb.mrlc) sit in the vault folder above.
    // Trashed encrypted videos keep their library row (is_encrypted = 1), so
    // the row count below covers them even though the trash file is named by
    // the row's display name.
    const db = await openDatabase();
    const row = await db.getFirstAsync<{ n: number }>(
      'SELECT COUNT(*) AS n FROM videos WHERE is_encrypted = 1',
    );
    if ((row?.n ?? 0) > 0) {
      return true;
    }
    // A trashed video whose library row is gone (or still encrypted): its file
    // in myreels-trash is named by the display name, so only this row can say.
    const trash = await db.getFirstAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM trash_items t
         LEFT JOIN videos v ON v.id = t.video_id
        WHERE v.id IS NULL OR v.is_encrypted = 1`,
    );
    return (trash?.n ?? 0) > 0;
  } catch {
    return true; // cannot tell: assume yes
  }
}
