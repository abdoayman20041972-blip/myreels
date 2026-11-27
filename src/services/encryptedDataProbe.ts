import { Directory, File, Paths } from 'expo-file-system';
import { openDatabase } from '../data/db';
import { ENCRYPTED_SUFFIX } from '../domain/vaultCrypto';
import { ENCRYPTED_VIDEO_SUFFIX } from '../domain/videoCrypto';

/**
 * 8.0.0 — "could anything on this device already be sealed with the master
 * key?" Used ONLY to decide whether a missing Keystore key may be replaced.
 *
 * Fails SAFE: returns true on any doubt (a directory that cannot be listed, a
 * database that cannot answer). A false positive only blocks creating a new
 * key (the old one is kept and retried later); a false negative would orphan
 * every encrypted file.
 */

/** Folders that can hold encrypted files (flat listing). */
const FILE_DIRS = [
  'myreels-vault-images',
  'myreels-vault',
  'myreels-private',
  'myreels-downloads',
  'myreels-trash',
  'myreels-hold',
] as const;

/** Encrypted thumbnails: every file in there is sealed. */
const THUMB_DIR = 'myreels-vthumbs';

export async function encryptedDataMayExist(): Promise<boolean> {
  try {
    for (const name of FILE_DIRS) {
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
    const thumbs = new Directory(Paths.document, THUMB_DIR);
    if (thumbs.exists && thumbs.list().length > 0) {
      return true;
    }
    const db = await openDatabase();
    const row = await db.getFirstAsync<{ n: number }>(
      'SELECT COUNT(*) AS n FROM videos WHERE is_encrypted = 1',
    );
    return (row?.n ?? 0) > 0;
  } catch {
    return true; // cannot tell: assume yes
  }
}
