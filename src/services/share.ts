import { Directory, File, Paths } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as Sharing from 'expo-sharing';
import type { VideoRow } from '../data/types';
import { materializePlain } from './videoCrypto';
import { sanitizeFilename } from '../domain/filename';

/**
 * Share the video FILE through the Android share sheet (plan 5.10).
 * The original file is never touched; a cache copy is used as fallback.
 */

const MIME_BY_EXT: Record<string, string> = {
  mp4: 'video/mp4',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  '3gp': 'video/3gpp',
  '3gpp': 'video/3gpp',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  m4v: 'video/mp4',
  ts: 'video/mp2t',
};

function mimeForFilename(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXT[ext] ?? 'video/*';
}

type ShareOutcome = 'ok' | 'unavailable' | 'error' | 'no-space';

type ShareOptions = {
  /** Title shown in the system share sheet (UI string owned by the caller). */
  dialogTitle?: string;
};

export async function shareVideoFile(
  video: VideoRow,
  options: ShareOptions = {},
): Promise<ShareOutcome> {
  const dialogTitle = options.dialogTitle ?? 'share';
  let releasePlain: () => void = () => undefined;
  try {
    if (!(await Sharing.isAvailableAsync())) {
      return 'unavailable';
    }
    // v2.4: private rows (downloads/vault) point straight at the sandbox file;
    // gallery rows resolve through MediaStore (localUri is the readable path).
    // v5.7: getAssetInfoAsync can THROW on some devices (its native side
    // re-reads the file and resolves full EXIF — the missing
    // ACCESS_MEDIA_LOCATION permission and cloud-synced rows both fail it).
    // The row's own content:// address is a perfectly shareable fallback —
    // the cache-copy path below handles whatever FileProvider cannot expose.
    let localUri = video.uri;
    if (video.is_encrypted === 1) {
      const plain = await materializePlain(video);
      if (!plain.ok) {
        return plain.reason === 'no-space' ? 'no-space' : 'error';
      }
      localUri = plain.uri;
      releasePlain = plain.release;
    }
    if (video.storage !== 'private') {
      try {
        localUri = (await MediaLibrary.getAssetInfoAsync(video.id)).localUri ?? video.uri;
      } catch {
        // fall back to the uri the library already holds
      }
    }
    const mimeType = mimeForFilename(video.filename);

    try {
      await Sharing.shareAsync(localUri, { mimeType, dialogTitle });
      return 'ok';
    } catch {
      // FileProvider cannot expose that path -> copy to cache and share the copy.
      const cacheDir = new Directory(Paths.cache, 'myreels-share');
      if (!cacheDir.exists) {
        cacheDir.create({ idempotent: true });
      }
      // Phase 3: sanitize before building the cache path — a name with a
      // separator would create unintended nested dirs and an empty name
      // would throw. Display names elsewhere stay untouched.
      const copy = new File(cacheDir, `${Date.now()}-${sanitizeFilename(video.filename)}`);
      // v6.10.x (تقرير المرحلة 4، V-11) — the new File API only speaks
      // app-sandbox paths: a `content://` uri (the getAssetInfoAsync
      // fallback) makes `new File(uri).copy()` throw. The legacy
      // ContentResolver-backed copyAsync handles content uris natively.
      if (localUri.startsWith('content://')) {
        await LegacyFileSystem.copyAsync({ from: localUri, to: copy.uri });
      } else {
        await new File(localUri).copy(copy);
      }
      try {
        await Sharing.shareAsync(copy.uri, { mimeType, dialogTitle });
        return 'ok';
      } finally {
        try {
          copy.delete();
        } catch {
          /* best effort */
        }
      }
    }
  } catch (error) {
    if (__DEV__) {
      console.error('[share] failed', error);
    }
    return 'error';
  } finally {
    releasePlain();
  }
}

/** Clears leftover share cache copies at app start (plan 5.10). */
export async function clearShareCache(): Promise<void> {
  try {
    const cacheDir = new Directory(Paths.cache, 'myreels-share');
    if (!cacheDir.exists) {
      return;
    }
    for (const entry of cacheDir.list()) {
      try {
        entry.delete();
      } catch {
        /* best effort */
      }
    }
  } catch {
    /* best effort */
  }
}
