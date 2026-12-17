import { Directory, File, Paths } from 'expo-file-system';
import { privateAreaDirName } from '../domain/privateAreas';
import { vaultDirName } from '../domain/mediaVault';
import { externalDirPath, toFilesystemPath } from '../domain/storageRoot';
import { hasAllFilesAccess, freeBytesAtPath } from './permissions';
import { currentExternalBase } from './externalBase';

/**
 * 8.3.0 — the real footprint of the app, measured by walking the directories.
 *
 * The space analyzer above it reads the LIBRARY's recorded sizes, which is the
 * right question for "which folder eats my space" but the wrong one for "how
 * much of the phone does this app actually hold". After the migration the
 * difference is the whole point: the same videos are still there, but ~11 GB of
 * them live outside the sandbox, so the internal footprint must SHRINK and the
 * external folder must carry the weight. Only a real directory walk can show
 * that.
 *
 * Every read is defensive: a folder that cannot be listed reports 0 bytes and
 * `reachable: false`, never a thrown error into a screen.
 */

export type UsageItem = {
  /** Stable key; the Arabic label lives in strings.ar. */
  key: string;
  bytes: number;
  files: number;
  /** False when the folder exists but could not be read (permission/IO). */
  reachable: boolean;
};

export type StorageBreakdown = {
  internalBytes: number;
  internal: UsageItem[];
  externalBytes: number;
  external: UsageItem[];
  externalRootUri: string | null;
  externalReachable: boolean;
  /** Free bytes on the EXTERNAL volume; NaN when it cannot be measured. */
  externalFreeBytes: number;
};

type ItemSpec = { key: string; dir: () => Directory };

function documentDir(name: string): Directory {
  return new Directory(Paths.document, name);
}

function cacheDir(name: string): Directory {
  return new Directory(Paths.cache, name);
}

/** Every sandbox folder the app writes media or plaintext temp files into. */
const INTERNAL_ITEMS: readonly ItemSpec[] = [
  { key: 'vaultVideos', dir: () => documentDir(privateAreaDirName('vault')) },
  { key: 'privateVideos', dir: () => documentDir(privateAreaDirName('private')) },
  { key: 'vaultPhotos', dir: () => documentDir(vaultDirName('images')) },
  { key: 'hold', dir: () => documentDir('myreels-hold') },
  { key: 'trash', dir: () => documentDir(privateAreaDirName('trash')) },
  { key: 'videoThumbs', dir: () => documentDir('myreels-vthumbs') },
  { key: 'playCache', dir: () => cacheDir('myreels-play') },
  { key: 'vaultTmp', dir: () => cacheDir('myreels-vault-tmp') },
  { key: 'thumbCache', dir: () => cacheDir('myreels-thumbs') },
  { key: 'vaultThumbCache', dir: () => cacheDir('myreels-vthumb-cache') },
  { key: 'viewerCache', dir: () => cacheDir('viewer-display') },
  { key: 'mediaCaches', dir: () => cacheDir('VideoThumbnails') },
  { key: 'imageCaches', dir: () => cacheDir('ImageManipulator') },
  { key: 'shareCache', dir: () => cacheDir('myreels-share') },
];

const EXTERNAL_ITEMS: readonly { key: string; area: 'vault' | 'private' | 'vault-images' }[] = [
  { key: 'externalVault', area: 'vault' },
  { key: 'externalPrivate', area: 'private' },
  { key: 'externalPhotos', area: 'vault-images' },
];

/** Recursive byte/file count. Unreadable subfolders are simply not counted. */
export function measureDirectory(dir: Directory, depth = 0): { bytes: number; files: number } {
  let bytes = 0;
  let files = 0;
  if (depth > 6) {
    return { bytes, files };
  }
  let items: Array<File | Directory>;
  try {
    items = dir.list();
  } catch {
    return { bytes, files };
  }
  for (const item of items) {
    try {
      if (item instanceof File) {
        bytes += item.size ?? 0;
        files += 1;
      } else {
        const nested = measureDirectory(item, depth + 1);
        bytes += nested.bytes;
        files += nested.files;
      }
    } catch {
      // a single unreadable entry must not hide the rest of the folder
    }
  }
  return { bytes, files };
}

function measureInternal(spec: ItemSpec): UsageItem {
  try {
    const dir = spec.dir();
    if (!dir.exists) {
      return { key: spec.key, bytes: 0, files: 0, reachable: true };
    }
    const { bytes, files } = measureDirectory(dir);
    return { key: spec.key, bytes, files, reachable: true };
  } catch {
    return { key: spec.key, bytes: 0, files: 0, reachable: false };
  }
}

/** Walks the sandbox and the external vault. Never throws. */
export async function scanStorageBreakdown(): Promise<StorageBreakdown> {
  const internal = INTERNAL_ITEMS.map(measureInternal);
  const internalBytes = internal.reduce((n, i) => n + i.bytes, 0);

  // 8.3.1 — the stored base is only written once a migration completes, so it
  // is null on a first run and between «copied everything» and «done»; fall
  // back to the device's own root exactly like the pre-flight does.
  const externalRootUri = await currentExternalBase();
  const external: UsageItem[] = EXTERNAL_ITEMS.map((spec) => ({
    key: spec.key,
    bytes: 0,
    files: 0,
    reachable: true,
  }));
  let externalBytes = 0;
  let externalReachable = externalRootUri != null;
  if (externalRootUri && hasAllFilesAccess()) {
    EXTERNAL_ITEMS.forEach((spec, index) => {
      try {
        const dir = new Directory(externalDirPath(externalRootUri, spec.area));
        if (!dir.exists) {
          return;
        }
        const { bytes, files } = measureDirectory(dir);
        external[index] = { key: spec.key, bytes, files, reachable: true };
        externalBytes += bytes;
      } catch {
        external[index] = { key: spec.key, bytes: 0, files: 0, reachable: false };
        externalReachable = false;
      }
    });
  } else if (externalRootUri) {
    // The base is remembered but the grant is gone: the bytes are still on the
    // phone and the screen must say so instead of showing a clean zero.
    externalReachable = false;
  }

  // 8.3.1 — the native helper wants a filesystem path, not the file:// uri.
  const free = externalRootUri ? freeBytesAtPath(toFilesystemPath(externalRootUri)) : Number.NaN;
  return {
    internalBytes,
    internal,
    externalBytes,
    external,
    externalRootUri,
    externalReachable,
    externalFreeBytes: free,
  };
}
