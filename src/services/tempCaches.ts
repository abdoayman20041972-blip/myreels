import { Directory, File, Paths } from 'expo-file-system';
import { toError } from '../domain/toError';
import { appendErrorLog } from '../ui/errorLog';
import { cleanPlaybackTemp } from './videoCrypto';
import { sweepVaultTempFiles } from './vaultCrypto';

/**
 * 8.3.0 — «مسح الكاش المؤقت الآن».
 *
 * One button that gives the disk back without breaking what is playing:
 *  - the decrypted playback temps, EXCEPT the copies a player holds right now
 *    (`cleanPlaybackTemp(null, false)` respects the in-use markers, so the video
 *    on screen keeps playing);
 *  - the vault-temp dir (share/save copies), wiped with age 0 — a manual clear
 *    is an explicit "now";
 *  - the plaintext frames expo-video-thumbnails and expo-image-manipulator leave
 *    behind in cache/VideoThumbnails and cache/ImageManipulator.
 *
 * Returns the bytes actually freed, measured before and after.
 */

const PLAIN_TEMP_DIRS = ['VideoThumbnails', 'ImageManipulator'] as const;

function measure(dir: Directory): number {
  try {
    if (!dir.exists) {
      return 0;
    }
    return dir.list().reduce((n, item) => {
      try {
        return n + (item instanceof File ? (item.size ?? 0) : 0);
      } catch {
        return n;
      }
    }, 0);
  } catch {
    return 0;
  }
}

function wipe(dir: Directory): void {
  try {
    if (!dir.exists) {
      return;
    }
    for (const item of dir.list()) {
      try {
        if (item instanceof File) {
          item.delete();
        }
      } catch {
        // a locked frame is retried next time
      }
    }
  } catch (error) {
    appendErrorLog({
      message: `[tempCaches] wipe failed: ${toError(error).message}`,
      at: Date.now(),
    });
  }
}

export function tempCacheBytes(): number {
  const play = new Directory(Paths.cache, 'myreels-play');
  const vaultTmp = new Directory(Paths.cache, 'myreels-vault-tmp');
  return (
    measure(play) +
    measure(vaultTmp) +
    PLAIN_TEMP_DIRS.reduce((n, name) => n + measure(new Directory(Paths.cache, name)), 0)
  );
}

export async function clearTempCachesNow(): Promise<{ freedBytes: number; removed: number }> {
  const before = tempCacheBytes();
  const removed = cleanPlaybackTemp(null, false);
  sweepVaultTempFiles(0);
  for (const name of PLAIN_TEMP_DIRS) {
    wipe(new Directory(Paths.cache, name));
  }
  const after = tempCacheBytes();
  return { freedBytes: Math.max(0, before - after), removed };
}
