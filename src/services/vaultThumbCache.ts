import { Directory, File, Paths } from 'expo-file-system';
import { appendErrorLog } from '../ui/errorLog';
import { onForceWipe } from './videoCrypto';

/**
 * 8.2.0 — PERSISTENT PLAINTEXT THUMBNAIL CACHE (prepared, OFF).
 *
 * He asked whether a second visit to «الصور الخاصة» could be instant. The
 * thumbnails are stored ENCRYPTED (`.thumb.mrlc`) and decrypted into memory,
 * so every launch pays one AES pass per visible cell. This module keeps the
 * already-decrypted 480 px JPEG on disk so a later visit can point <Image> at
 * a file and skip the decrypt entirely.
 *
 * PRIVACY — this is the one place in the vault where PLAINTEXT hits the disk,
 * so it is built to be safe first and fast second:
 *  - only the 480 px THUMBNAIL is ever written, never a full-size photo;
 *  - it lives in the app's CACHE directory (the OS may clear it at will) under
 *    its own folder, one file per photo, named from the vault file name;
 *  - it is wiped by the force wipe, when a decoy session starts, and at boot,
 *    so nothing plaintext survives a process death or a decoy session;
 *  - it is OFF unless the owner turns it on: the flag is one settings key
 *    (`vault_thumb_disk_cache`), default off, so enabling it needs no build.
 *
 * While the flag is off every function here is a no-op and the screen behaves
 * exactly as it does today.
 */

const DIR_NAME = 'myreels-vthumb-cache';
/** The settings key that turns it on (one flag, no UI yet). */
export const DISK_CACHE_SETTING_KEY = 'vault_thumb_disk_cache';

let enabled = false;

/** Turns the cache on/off for this session (the settings row / a test). */
export function setVaultThumbDiskCacheEnabled(on: boolean): void {
  enabled = on;
  if (!on) {
    wipeVaultThumbDiskCache();
  }
}

export function isVaultThumbDiskCacheEnabled(): boolean {
  return enabled;
}

function dir(): Directory {
  return new Directory(Paths.cache, DIR_NAME);
}

function fileFor(entryUri: string): File {
  const name = entryUri.slice(entryUri.lastIndexOf('/') + 1);
  return new File(dir(), `${name.replace(/[^A-Za-z0-9._-]/g, '_')}.jpg`);
}

function ensureDir(): Directory {
  const d = dir();
  if (!d.exists) {
    d.create({ idempotent: true });
  }
  return d;
}

/** The cached plaintext thumbnail for an entry, or null (no-op when off). */
export function getCachedVaultThumb(entryUri: string): string | null {
  if (!enabled) {
    return null;
  }
  try {
    const f = fileFor(entryUri);
    return f.exists ? f.uri : null;
  } catch {
    return null;
  }
}

/**
 * Stores the 480 px JPEG that was just rendered for an entry. `sourceUri` is a
 * DISPLAY file (already THUMB_WIDTH_PX) or a data URI — never a full photo;
 * the caller is the grid cell, which only ever has the small render.
 */
export async function putCachedVaultThumb(
  entryUri: string,
  sourceUri: string,
): Promise<boolean> {
  if (!enabled) {
    return false;
  }
  try {
    const target = new File(ensureDir(), fileFor(entryUri).name);
    if (target.exists) {
      return true;
    }
    const part = new File(dir(), `${target.name}.part`);
    if (part.exists) {
      part.delete();
    }
    if (sourceUri.startsWith('data:')) {
      const comma = sourceUri.indexOf(',');
      if (comma < 0) {
        return false;
      }
      await part.write(sourceUri.slice(comma + 1), { encoding: 'base64' });
    } else {
      await part.write(await new File(sourceUri).bytes());
    }
    await part.move(target);
    return true;
  } catch (error) {
    appendErrorLog({
      message: `[vaultThumbCache] could not cache a thumbnail: ${(error as Error).message}`,
      at: Date.now(),
    });
    return false;
  }
}

/** Drops one entry's cached thumbnail (photo deleted / decrypted back). */
export function dropCachedVaultThumb(entryUri: string): void {
  try {
    const f = fileFor(entryUri);
    if (f.exists) {
      f.delete();
    }
  } catch {
    // best effort
  }
}

/**
 * Wipes every plaintext thumbnail. Called by the force wipe, on a decoy
 * session, at boot, and whenever the flag is turned off. Never throws.
 */
export function wipeVaultThumbDiskCache(): void {
  try {
    const d = dir();
    if (d.exists) {
      d.delete();
    }
  } catch {
    // best effort
  }
}

// The force wipe is the one hook that already means "destroy everything
// decrypted"; the plaintext cache joins it.
onForceWipe(wipeVaultThumbDiskCache);

/** Test hook. */
export function resetVaultThumbCacheForTests(): void {
  enabled = false;
  wipeVaultThumbDiskCache();
}
