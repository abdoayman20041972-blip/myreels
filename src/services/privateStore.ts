import { Directory, File, Paths } from 'expo-file-system';
import * as LegacyFS from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { createVideoPlayer, type VideoPlayer } from 'expo-video';
import { sanitizeFilename } from '../domain/filename';
import { appendErrorLog } from '../ui/errorLog';
import { withSystemDialogGuard } from '../state/uiStore';

/**
 * v2.4 — private storage ("MyReels vault").
 *
 * Files under Paths.document are inside the app sandbox (/data/user/0/<pkg>/files):
 * invisible to the phone gallery, file managers, USB and every other app.
 * Three areas live there:
 * - myreels-downloads: finished link downloads (folder "التنزيلات")
 * - myreels-vault:     hidden videos (real hiding — the gallery copy is deleted)
 * - myreels-private:   v2.6 "خاص بالتطبيق" videos — the file is app-only while
 *                      the ROW keeps its original folder (badge in the UI;
 *                      is_private=1, still visible in the reels unlike the vault)
 *
 * This module is ONLY file-system + MediaLibrary plumbing; DB/store
 * orchestration lives in libraryStore / vaultMigration.
 */

export type PrivateArea = 'downloads' | 'vault' | 'private';

const MIN_VIDEO_BYTES = 1024;

function areaDirName(area: PrivateArea): string {
  if (area === 'vault') {
    return 'myreels-vault';
  }
  if (area === 'private') {
    return 'myreels-private';
  }
  return 'myreels-downloads';
}

/** The (created-on-demand) private directory for an area. */
export function privateDir(area: PrivateArea): Directory {
  const dir = new Directory(Paths.document, areaDirName(area));
  if (!dir.exists) {
    dir.create({ idempotent: true });
  }
  return dir;
}

/** 'clip.mp4' -> 'clip (2).mp4' -> … until nothing on disk collides. */
export function uniqueNameIn(dir: Directory, filename: string): string {
  let safe = sanitizeFilename(filename, `video-${Date.now()}`);
  // A recognizable video extension is REQUIRED for the gallery export later
  // (createAssetAsync refuses extension-less files).
  if (!/\.[a-z0-9]{2,5}$/i.test(safe)) {
    safe += '.mp4';
  }
  if (!new File(dir, safe).exists) {
    return safe;
  }
  const dot = safe.lastIndexOf('.');
  const base = dot > 0 ? safe.slice(0, dot) : safe;
  const ext = dot > 0 ? safe.slice(dot) : '';
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${base} (${i})${ext}`;
    if (!new File(dir, candidate).exists) {
      return candidate;
    }
  }
  return `${base}-${Date.now()}${ext}`;
}

/**
 * Moves a finished temp/cache file into a private area (rename — the temp dir
 * and the files dir share the same filesystem, so this is instant).
 */
export async function moveIntoPrivate(
  tempUri: string,
  preferredName: string,
  area: PrivateArea,
): Promise<{ uri: string; filename: string }> {
  const dir = privateDir(area);
  const name = uniqueNameIn(dir, preferredName);
  const target = new File(dir, name);
  await new File(tempUri).move(target);
  if (!target.exists) {
    throw new Error(`moving into ${area} failed`);
  }
  return { uri: target.uri, filename: name };
}

/** Moves a file between private areas (downloads <-> vault <-> private). */
export async function moveWithinPrivate(
  uri: string,
  filename: string,
  area: PrivateArea,
): Promise<{ uri: string; filename: string }> {
  const dir = privateDir(area);
  const name = uniqueNameIn(dir, filename);
  const target = new File(dir, name);
  await new File(uri).move(target);
  if (!target.exists) {
    throw new Error(`moving within private storage failed`);
  }
  return { uri: target.uri, filename: name };
}

export function privateFileExists(uri: string): boolean {
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

export function deletePrivateFile(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch (error) {
    appendErrorLog({
      message: `[privateStore] delete failed: ${(error as Error).message}`,
      at: Date.now(),
    });
  }
}

/**
 * Copies a GALLERY asset into a private area ('vault' or 'private').
 * `getAssetInfoAsync().localUri` gives the real file path behind the
 * content:// uri (the same trick share.ts has used since v2.0); the copy is
 * the async native one so a big file never blocks the JS thread. Throws when
 * the copy cannot be produced — the caller aborts the move and nothing is lost.
 */
export async function copyGalleryFileToPrivate(
  assetId: string,
  filename: string,
  area: 'vault' | 'private',
): Promise<{ uri: string; filename: string }> {
  const info = await MediaLibrary.getAssetInfoAsync(assetId);
  const source = info.localUri ?? info.uri;
  const dir = privateDir(area);
  const name = uniqueNameIn(dir, filename);
  const target = new File(dir, name);
  try {
    if (source.startsWith('file:')) {
      await LegacyFS.copyAsync({ from: source, to: target.uri });
    } else {
      // content:// uri: the new File API only speaks file:// — best effort.
      await new File(source).copy(target);
    }
  } catch (error) {
    appendErrorLog({
      message: `[privateStore] ${area} copy failed: ${(error as Error).message}`,
      at: Date.now(),
    });
    try {
      if (target.exists) {
        target.delete();
      }
    } catch {
      /* best effort */
    }
    throw error instanceof Error ? error : new Error(String(error));
  }
  if (!target.exists || target.size < MIN_VIDEO_BYTES) {
    try {
      if (target.exists) {
        target.delete();
      }
    } catch {
      /* best effort */
    }
    throw new Error(`${area} copy is too small to be a video`);
  }
  return { uri: target.uri, filename: name };
}

/** Deletes gallery assets. Throws when the system dialog is denied/cancelled.
 *  v3.0: guarded — the Android 13+ confirm dialog "backgrounds" the app for
 *  a moment, which must NEVER re-engage the app lock (fingerprint only at
 *  app entry / hidden folder entry, per the user's rule). */
export async function deleteFromGallery(assetIds: string[]): Promise<void> {
  await withSystemDialogGuard(() => MediaLibrary.deleteAssetsAsync(assetIds));
}

/**
 * Exports a private file back into the phone gallery. Returns the FULL asset
 * info (id, uri, duration, dimensions, album) of the newly created asset.
 * v3.0: guarded the same way as deleteFromGallery — some OEM builds flash a
 * system sheet during createAssetAsync, and that must not lock the app.
 */
export async function exportPrivateToGallery(
  uri: string,
): Promise<MediaLibrary.Asset & { albumId?: string | null }> {
  const asset = await withSystemDialogGuard(() => MediaLibrary.createAssetAsync(uri));
  try {
    const info = await MediaLibrary.getAssetInfoAsync(asset.id);
    return info ?? asset;
  } catch {
    return asset; // metadata probe failed — the asset itself is enough
  }
}

/** Best-effort width/height probe (also warms nothing else — the thumbnail
 *  file it creates is a throwaway in the cache dir). */
export async function probeDimensions(
  uri: string,
): Promise<{ width: number | null; height: number | null }> {
  try {
    const result = await VideoThumbnails.getThumbnailAsync(uri, {
      time: 1000,
      quality: 0.2,
    });
    return {
      width: result.width > 0 ? result.width : null,
      height: result.height > 0 ? result.height : null,
    };
  } catch {
    return { width: null, height: null };
  }
}

/**
 * Best-effort duration probe: a detached expo-video player loads the local
 * file's metadata and reports its duration. Resolves 0 on timeout/error —
 * the feed back-fills the duration on first playback anyway.
 */
export function probeDurationMs(uri: string, timeoutMs = 8000): Promise<number> {
  return new Promise<number>((resolve) => {
    let settled = false;
    let player: VideoPlayer | null = null;
    const finish = (ms: number): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      try {
        player?.release();
      } catch {
        /* best effort */
      }
      resolve(Number.isFinite(ms) && ms > 0 ? Math.round(ms) : 0);
    };
    const timer = setTimeout(() => finish(0), timeoutMs);
    try {
      player = createVideoPlayer(uri);
      player.addListener('statusChange', ({ status }) => {
        if (status === 'readyToPlay') {
          finish((player?.duration ?? 0) * 1000);
        } else if (status === 'error') {
          finish(0);
        }
      });
    } catch {
      finish(0);
    }
  });
}
