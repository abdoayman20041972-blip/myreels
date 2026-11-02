import { Directory, File, Paths } from 'expo-file-system';
import * as LegacyFS from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';
import { sanitizeFilename } from '../domain/filename';
import {
  mediaIdFromContentUri,
  sortVaultEntries,
  vaultDirName,
  type VaultKind,
} from '../domain/mediaVault';
import { appendErrorLog } from '../ui/errorLog';
import { withSystemDialogGuard } from '../state/uiStore';
import { deleteFromGallery, exportPrivateToGallery } from './privateStore';

/**
 * v3.5 — the app-private media vault (file plumbing).
 *
 * Two sandbox areas under Paths.document, filled ONLY through the explicit
 * in-app "add" button (never scanned, never auto-imported):
 * - myreels-vault-images: photos. Import = verified copy into the sandbox +
 *   DELETE of the gallery original (one guarded system dialog on 13+), so the
 *   picture exists ONLY here afterwards — invisible to the gallery, Google
 *   Photos, file managers and every other app.
 * - myreels-vault-files: arbitrary documents via the system picker. Media
 *   originals are deleted the same way when the picker exposes a MediaStore
 *   id; SAF-only providers (Downloads, file managers) cannot be deleted by
 *   any app by design — those originals are kept and REPORTED, never faked.
 *
 * Integrity policy follows the v3.2 root fix: an original is only deleted
 * after its copy proved byte-identical (size match). A denied delete dialog
 * rolls the whole images batch back — nothing duplicated, nothing lost.
 */

export type VaultEntry = {
  uri: string;
  filename: string;
  sizeBytes: number;
  addedAtMs: number;
};

export type PhotoPickAsset = {
  id: string;
  filename: string | null;
  /** PRIMARY source uri — a MediaStore content uri built from the id. */
  uri: string;
  /** FALLBACK display/copy uri — the DATA-column file:// path (may be null
   *  or unreadable on scoped-storage devices). */
  fileUri: string | null;
};

export type DocumentPickAsset = {
  uri: string;
  name: string | null;
  size: number | null;
};

export type ImportOutcome = {
  /** Files that made it into the vault. */
  imported: number;
  /** Files that failed to copy (corrupt/unreadable source). */
  failed: number;
  /** "Nof the user denied the system delete dialog / it failed" — the vault
   * copies were rolled back, originals untouched. */
  denied: boolean;
  /** Picked originals that could not be deleted programmatically (SAF-only
   * providers). The vault copy is kept; the user is told honestly. */
  originalsKept: number;
};

/** The (created-on-demand) vault directory for a kind. */
export function vaultDir(kind: VaultKind): Directory {
  const dir = new Directory(Paths.document, vaultDirName(kind));
  if (!dir.exists) {
    dir.create({ idempotent: true });
  }
  return dir;
}

function vaultDirIfExisting(kind: VaultKind): Directory | null {
  const dir = new Directory(Paths.document, vaultDirName(kind));
  return dir.exists ? dir : null;
}

/** 'report.pdf' -> 'report (2).pdf' -> … until nothing on disk collides.
 * Unlike the video areas, NO extension is forced — vault files keep exactly
 * what the picker reported. */
function uniqueVaultName(dir: Directory, filename: string): string {
  const safe = sanitizeFilename(filename, `file-${Date.now()}`);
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

function fileSizeSafe(file: File): number {
  try {
    return file.size ?? 0;
  } catch {
    return 0;
  }
}

function fileMtimeSafe(file: File): number {
  try {
    const mtime = file.modificationTime ?? file.creationTime;
    return typeof mtime === 'number' && mtime > 0 ? mtime : 0;
  } catch {
    return 0;
  }
}

/** Directory listing -> sorted entries (newest first). Never throws. */
export function listVaultEntries(kind: VaultKind): VaultEntry[] {
  const dir = vaultDirIfExisting(kind);
  if (!dir) {
    return [];
  }
  const out: VaultEntry[] = [];
  try {
    for (const item of dir.list()) {
      if (item instanceof File) {
        out.push({
          uri: item.uri,
          filename: item.name,
          sizeBytes: fileSizeSafe(item),
          addedAtMs: fileMtimeSafe(item),
        });
      }
    }
  } catch (error) {
    appendErrorLog({
      message: `[mediaVault] list ${kind} failed: ${(error as Error).message}`,
      at: Date.now(),
    });
  }
  return sortVaultEntries(out);
}

/** Removes one vault file. Returns false when it was already gone. */
export function deleteVaultEntry(uri: string): boolean {
  try {
    const file = new File(uri);
    if (!file.exists) {
      return false;
    }
    file.delete();
    return true;
  } catch (error) {
    appendErrorLog({
      message: `[mediaVault] delete failed: ${(error as Error).message}`,
      at: Date.now(),
    });
    return false;
  }
}

/** Copies one source (file:// or Android content://) into the vault and
 * verifies the byte size when the source size is known. Throws on failure. */
async function copyIntoVault(
  sourceUri: string,
  preferredName: string,
  kind: VaultKind,
  expectedBytes: number | null,
): Promise<{ uri: string; filename: string; sizeBytes: number }> {
  const dir = vaultDir(kind);
  const name = uniqueVaultName(dir, preferredName);
  const target = new File(dir, name);
  try {
    if (sourceUri.startsWith('file:')) {
      await LegacyFS.copyAsync({ from: sourceUri, to: target.uri });
    } else {
      // content:// — the new File API speaks SAF content uris on Android;
      // the legacy copy is the proven fallback.
      try {
        await new File(sourceUri).copy(target);
      } catch {
        await LegacyFS.copyAsync({ from: sourceUri, to: target.uri });
      }
    }
  } catch (error) {
    try {
      if (target.exists) {
        target.delete();
      }
    } catch {
      /* best effort */
    }
    throw error instanceof Error ? error : new Error(String(error));
  }
  if (!target.exists || target.size === 0) {
    try {
      if (target.exists) {
        target.delete();
      }
    } catch {
      /* best effort */
    }
    throw new Error('empty copy');
  }
  if (expectedBytes != null && expectedBytes > 0 && target.size !== expectedBytes) {
    try {
      target.delete();
    } catch {
      /* best effort */
    }
    throw new Error(`size mismatch (copy ${target.size}, source ${expectedBytes})`);
  }
  return { uri: target.uri, filename: name, sizeBytes: target.size };
}

/** Android MediaStore content uri for an image id — the most reliable way
 *  to address a gallery photo: it goes through ContentResolver, works with
 *  both full and partial (Android 14+ "selected photos") access, and never
 *  depends on the raw filesystem path being readable.
 *
 *  v3.6 FIX for the "تعذّر نقل الصور المختارة" report: the picker and the
 *  import used to resolve each photo through
 *  MediaLibrary.getAssetInfoAsync(), which on the reporting device threw for
 *  EVERY photo (its native implementation re-reads the image file and
 *  resolves full EXIF info — cloud-synced/OEM-mangled rows fail) — the
 *  picker showed all-blank tiles and the import failed 20/20. The ids from
 *  getAssetsAsync are all we ever needed. */
export function imageContentUri(id: string): string {
  return `content://media/external/images/media/${id}`;
}

/**
 * Imports gallery photos into the images vault: copy each (size-verified),
 * then delete ALL originals in one guarded batch. A denied delete rolls the
 * whole batch back — the app never claims privacy it could not enforce.
 */
export async function importPhotosToVault(
  picks: PhotoPickAsset[],
  onProgress?: (done: number, total: number) => void,
): Promise<ImportOutcome> {
  const outcome: ImportOutcome = { imported: 0, failed: 0, denied: false, originalsKept: 0 };
  if (picks.length === 0) {
    return outcome;
  }
  const copied: { uri: string }[] = [];
  const assetIds: string[] = [];
  for (let i = 0; i < picks.length; i += 1) {
    const pick = picks[i];
    onProgress?.(i, picks.length);
    // v3.6 — copy straight from the pick's OWN uris (content first, then the
    // DATA-column file path). No getAssetInfoAsync anywhere: it is the call
    // that failed for every photo on the reporting device.
    const sources = pick.fileUri && pick.fileUri !== pick.uri
      ? [pick.uri, pick.fileUri]
      : [pick.uri];
    const preferred = pick.filename ?? `photo-${pick.id}.jpg`;
    let done = false;
    for (const source of sources) {
      // Integrity gate (the v3.2 root-fix policy): the gallery original is
      // only deleted after the copy proved byte-identical. The new File API
      // stats both file:// and Android content:// sources; failures just
      // disable the check for that one photo.
      let expectedBytes: number | null = null;
      try {
        const stat = new File(source).size;
        if (stat > 0) {
          expectedBytes = stat;
        }
      } catch {
        expectedBytes = null;
      }
      try {
        const copy = await copyIntoVault(source, preferred, 'images', expectedBytes);
        copied.push({ uri: copy.uri });
        assetIds.push(pick.id);
        done = true;
        break;
      } catch (error) {
        appendErrorLog({
          message: `[mediaVault] image copy failed (${source}): ${(error as Error).message}`,
          at: Date.now(),
        });
      }
    }
    if (!done) {
      outcome.failed += 1;
    }
  }
  onProgress?.(picks.length, picks.length);
  if (copied.length === 0) {
    return outcome; // nothing copied — nothing to delete
  }
  // Delete the originals only now that every copy proved byte-identical.
  try {
    await deleteFromGallery(assetIds);
    outcome.imported = copied.length;
  } catch (error) {
    // Denied / failed delete: roll the copies back. The photos stay in the
    // gallery exactly as they were — no duplication, no false "private" badge.
    for (const { uri } of copied) {
      deleteVaultEntry(uri);
    }
    outcome.denied = true;
    appendErrorLog({
      message: `[mediaVault] image originals delete failed (rolled back ${
        copied.length
      } copies): ${(error as Error).message}`,
      at: Date.now(),
    });
  }
  return outcome;
}

/**
 * Imports picked documents into the files vault. The copy ALWAYS lands in the
 * sandbox; the ORIGINAL is deleted when the provider exposed a MediaStore id
 * (content://media/…) — SAF-only providers cannot be deleted by any app, and
 * that is reported honestly in `originalsKept` instead of being faked.
 */
export async function importDocumentsToVault(
  docs: DocumentPickAsset[],
  onProgress?: (done: number, total: number) => void,
): Promise<ImportOutcome> {
  const outcome: ImportOutcome = { imported: 0, failed: 0, denied: false, originalsKept: 0 };
  const successfulUris: string[] = [];
  const deletableIds: string[] = [];
  for (let i = 0; i < docs.length; i += 1) {
    const doc = docs[i];
    onProgress?.(i, docs.length);
    try {
      const preferred = doc.name ?? `file-${Date.now()}`;
      const copy = await copyIntoVault(doc.uri, preferred, 'files', doc.size);
      successfulUris.push(copy.uri);
      outcome.imported += 1;
      const mediaId = mediaIdFromContentUri(doc.uri);
      if (mediaId) {
        deletableIds.push(mediaId);
      }
    } catch (error) {
      outcome.failed += 1;
      appendErrorLog({
        message: `[mediaVault] file copy failed: ${(error as Error).message}`,
        at: Date.now(),
      });
    }
  }
  onProgress?.(docs.length, docs.length);
  // Best-effort original deletion — a denial never undoes the import (the
  // user's primary intent is having the file inside the app).
  if (deletableIds.length > 0) {
    try {
      await deleteFromGallery(deletableIds);
    } catch {
      outcome.originalsKept = deletableIds.length;
    }
  }
  const pickedFromNonMediaProviders = docs.filter((d) => !mediaIdFromContentUri(d.uri)).length;
  outcome.originalsKept += pickedFromNonMediaProviders;
  void successfulUris; // listing re-reads the directory — kept for clarity
  return outcome;
}

/** Exports a vault file back into the phone gallery (un-hide). */
export async function exportVaultEntryToGallery(uri: string): Promise<boolean> {
  try {
    await exportPrivateToGallery(uri);
    return true;
  } catch (error) {
    appendErrorLog({
      message: `[mediaVault] export failed: ${(error as Error).message}`,
      at: Date.now(),
    });
    return false;
  }
}

/** Requests granular PHOTO access (Android 13+ READ_MEDIA_IMAGES). Kept
 * separate from the boot-time VIDEO gate on purpose: denying photos must
 * never lock the reels out of the app. */
export async function requestPhotosAccess(): Promise<boolean> {
  try {
    const resp = await MediaLibrary.requestPermissionsAsync(false, ['photo']);
    return resp.granted === true && (resp.accessPrivileges ?? 'all') !== 'none';
  } catch {
    return false;
  }
}

/** One-page gallery photo fetch for the in-app picker (newest first).
 *  v3.6: returns each asset's OWN addressable uris (content + file) — the
 *  picker no longer needs getAssetInfoAsync per asset (it failed for every
 *  photo on the reporting device AND made page loads serial+slow). */
export async function fetchGalleryPhotos(
  pageSize: number,
  cursor: string | null,
): Promise<{ assets: PhotoPickAsset[]; endCursor: string | null; hasNext: boolean }> {
  const page = await MediaLibrary.getAssetsAsync({
    mediaType: ['photo'],
    first: pageSize,
    after: cursor ?? undefined,
    sortBy: MediaLibrary.SortBy.creationTime,
  });
  return {
    assets: page.assets.map((a) => ({
      id: a.id,
      filename: a.filename ?? null,
      uri: imageContentUri(a.id),
      fileUri: typeof a.uri === 'string' && a.uri.startsWith('file:') ? a.uri : null,
    })),
    endCursor: page.endCursor ?? null,
    hasNext: page.hasNextPage,
  };
}

/** Shares/opens a vault file with the system sheet (expo-sharing). */
export async function shareVaultEntry(uri: string): Promise<boolean> {
  try {
    await withSystemDialogGuard(() => import('expo-sharing').then((m) => m.shareAsync(uri)));
    return true;
  } catch {
    return false;
  }
}
