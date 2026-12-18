import { Directory, File, Paths } from 'expo-file-system';
import { toError } from '../domain/toError';
import * as LegacyFS from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';
import { Image } from 'react-native';
import { sanitizeFilename } from '../domain/filename';
import {
  sortVaultEntries,
  vaultDirName,
  type VaultKind,
} from '../domain/mediaVault';
import {
  displayNameOf,
  encryptedNameOf,
  isEncryptedName,
  isThumbName,
  thumbNameOf,
} from '../domain/vaultCrypto';
import {
  deleteTempFile,
  decryptToTempFile,
  encryptVaultFileAt,
  evictDecryptedUri,
  writeEncryptedThumb,
} from './vaultCrypto';
import { appendErrorLog } from '../ui/errorLog';
import { deleteFromGalleryWithSurvivors, exportPrivateToGallery } from './privateStore';

/**
 * v3.5 — the app-private media vault (file plumbing).
 *
 * Two sandbox areas under Paths.document, filled ONLY through the explicit
 * in-app "add" button (never scanned, never auto-imported):
 * - myreels-vault-images: photos. Import = verified copy into the sandbox +
 *   DELETE of the gallery original (one guarded system dialog on 13+), so the
 *   picture exists ONLY here afterwards — invisible to the gallery, Google
 *   Photos, file managers and every other app.
 *
 * Integrity policy follows the v3.2 root fix: an original is only deleted
 * after its copy proved byte-identical (size match). A denied delete dialog
 * rolls the whole images batch back — nothing duplicated, nothing lost.
 *
 * v4.2 — ENCRYPTION AT REST: every new import is sealed with AES-256-GCM
 * (key in the Android Keystore) and renamed with a .mrlc suffix; photos also
 * get an encrypted thumbnail sibling for the grid. Existing plaintext files
 * migrate automatically when the vault screen opens (migrateVaultToEncrypted
 * in services/vaultCrypto). Plaintext legacy entries are listed with
 * encrypted:false until the migration seals them.
 */

export type VaultEntry = {
  uri: string;
  filename: string;
  sizeBytes: number;
  addedAtMs: number;
  /** v4.2 — false for legacy/over-cap files not yet sealed with .mrlc. */
  encrypted: boolean;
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

type ImportOutcome = {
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
  /** Full-review fix 3 — photos over the at-rest cap that were imported but
   *  left UNENCRYPTED (sandboxed app-private). The UI must say so plainly. */
  leftUnencrypted: number;
};

/** The (created-on-demand) vault directory for a kind. */
function vaultDir(kind: VaultKind): Directory {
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
/**
 * 8.3.6 — a name is taken when EITHER the plain file or its sealed
 * `<name>.mrlc` sibling exists. The old check looked at the plain name only, so
 * a second `image.jpg` was accepted while `image.jpg.mrlc` (the sealed first
 * one) already sat in the folder; sealing then refused to overwrite it and the
 * new photo stayed unencrypted and silent.
 */
function vaultNameTaken(dir: Directory, name: string): boolean {
  return new File(dir, name).exists || new File(dir, encryptedNameOf(name)).exists;
}

function uniqueVaultName(dir: Directory, filename: string): string {
  const safe = sanitizeFilename(filename, `file-${Date.now()}`);
  if (!vaultNameTaken(dir, safe)) {
    return safe;
  }
  const dot = safe.lastIndexOf('.');
  const base = dot > 0 ? safe.slice(0, dot) : safe;
  const ext = dot > 0 ? safe.slice(dot) : '';
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${base} (${i})${ext}`;
    if (!vaultNameTaken(dir, candidate)) {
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

/** Directory listing -> sorted entries (newest first). Never throws.
 *  v4.2 — encrypted thumbnails are skipped; .mrlc names are stripped for
 *  display and flagged `encrypted`. */
export function listVaultEntries(kind: VaultKind): VaultEntry[] {
  const dir = vaultDirIfExisting(kind);
  if (!dir) {
    return [];
  }
  const out: VaultEntry[] = [];
  try {
    for (const item of dir.list()) {
      if (item instanceof File && !isThumbName(item.name) && !item.name.endsWith('.tmp')) {
        out.push({
          uri: item.uri,
          filename: displayNameOf(item.name),
          sizeBytes: fileSizeSafe(item),
          addedAtMs: fileMtimeSafe(item),
          encrypted: isEncryptedName(item.name),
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

/** Removes one vault file (and its encrypted thumbnail sibling).
 *  Returns false when it was already gone. v5.5: the decrypted data-URI
 *  cache entry (and the thumbnail's) leaves with it — plaintext must not
 *  outlive its ciphertext in memory. */
export function deleteVaultEntry(uri: string): boolean {
  try {
    evictDecryptedUri(uri);
    const file = new File(uri);
    if (!file.exists) {
      return false;
    }
    file.delete();
    // v4.2 — the photo's encrypted thumbnail goes with it.
    const thumb = new File(uri.slice(0, uri.lastIndexOf('/')), thumbNameOf(file.name));
    if (thumb.exists) {
      try {
        thumb.delete();
      } catch {
        /* best effort */
      }
    }
    return true;
  } catch (error) {
    appendErrorLog({
      message: `[mediaVault] delete failed: ${(error as Error).message}`,
      at: Date.now(),
    });
    return false;
  }
}

/** Copies one source (file:// or Android content://) into the vault,
 * verifies the byte size when the source size is known, then seals the copy
 * with AES-256-GCM (v4.2). Throws on copy/verify failure.
 *
 * H-05 (تقرير المرحلة 6) — `verifyPlainCopy`: when the SOURCE size is
 * unknown (content:// rows where File.size throws or reports 0) the byte
 * gate above is disabled, and a silently truncated copy used to become
 * the app's ONLY copy right before the gallery original was deleted.
 * The caller's decode probe runs on the PLAINTEXT copy (before sealing)
 * and a failed probe rejects the copy exactly like a size mismatch. */
async function copyIntoVault(
  sourceUri: string,
  preferredName: string,
  kind: VaultKind,
  expectedBytes: number | null,
  verifyPlainCopy?: (plainUri: string) => Promise<boolean>,
): Promise<{
  uri: string;
  filename: string;
  sizeBytes: number;
  overCap: boolean;
  unsealed: boolean;
}> {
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
    throw toError(error);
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
  // H-05 — the byte gate is DISABLED when the source size is unknown; the
  // caller's decode probe is the substitute integrity signal.
  if (expectedBytes == null && verifyPlainCopy != null) {
    const sound = await verifyPlainCopy(target.uri);
    if (!sound) {
      try {
        target.delete();
      } catch {
        /* best effort */
      }
      throw new Error('unverifiable copy (source size unknown, decode probe failed)');
    }
  }
  // v4.2 — seal the verified copy (encrypt + rename to .mrlc + thumbnail).
  // A crypto failure NEVER loses the file: the plaintext entry survives and
  // the migration sweep retries it later.
  const { uri: sealedUri, overCap, unsealed } = await sealVaultCopy(target.uri, kind);
  const sealed = new File(sealedUri);
  return {
    uri: sealed.uri,
    filename: displayNameOf(sealed.name),
    sizeBytes: fileSizeSafe(sealed),
    overCap,
    unsealed,
  };
}

/**
 * v4.2 — seals a freshly copied plaintext vault file with AES-256-GCM:
 * images also get an encrypted thumbnail first. NEVER throws data away — a
 * crypto failure leaves the plaintext entry alive (still sandboxed, listed
 * with encrypted:false, retried by the migration sweep). Returns the final
 * (possibly renamed) uri; `overCap` marks an entry the size cap left
 * unencrypted ON PURPOSE (full-review fix 3 — reported honestly, never
 * retried by the migration sweep). */
async function sealVaultCopy(
  copyUri: string,
  kind: VaultKind,
): Promise<{ uri: string; overCap: boolean; unsealed: boolean }> {
  try {
    if (kind === 'images') {
      const file = new File(copyUri);
      await writeEncryptedThumb(copyUri, file.name);
    }
    const sealedUri = await encryptVaultFileAt(copyUri);
    // null = over the at-rest cap: keep the plaintext entry and say so.
    return { uri: sealedUri ?? copyUri, overCap: sealedUri == null, unsealed: sealedUri == null };
  } catch (error) {
    appendErrorLog({
      message: `[mediaVault] seal failed (kept plaintext): ${(error as Error).message}`,
      at: Date.now(),
    });
    // 8.3.6 — a FAILED seal used to answer overCap:false, so the run counted
    // nothing and the user was never told this entry sits unencrypted in the
    // app while its gallery original is already gone. `unsealed` carries it.
    return { uri: copyUri, overCap: false, unsealed: true };
  }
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

/** H-05 (تقرير المرحلة 6) — decodability probe for a copied photo whose
 *  SOURCE size could not be read: a bounds decode of the plaintext copy
 *  (no re-encode, no temp file — unlike the manipulator) is the strongest
 *  integrity signal available without the source size. Resolves false on
 *  any failure or a 10s stall; never throws. */
function probeImageDecodable(uri: string): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean): void => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(ok);
      }
    };
    const timer = setTimeout(() => finish(false), 10_000);
    try {
      Image.getSize(
        uri,
        (width, height) => finish(width > 0 && height > 0),
        () => finish(false),
      );
    } catch {
      finish(false);
    }
  });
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
  const outcome: ImportOutcome = {
    imported: 0,
    failed: 0,
    denied: false,
    originalsKept: 0,
    leftUnencrypted: 0,
  };
  if (picks.length === 0) {
    return outcome;
  }
  const copied: { uri: string; overCap: boolean; unsealed: boolean }[] = [];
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
        const copy = await copyIntoVault(
          source,
          preferred,
          'images',
          expectedBytes,
          // H-05 — the decode probe only runs when the byte gate is off.
          expectedBytes == null ? probeImageDecodable : undefined,
        );
        copied.push({ uri: copy.uri, overCap: copy.overCap, unsealed: copy.unsealed });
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
  // v5.7 — PARTIAL-DELETE-SAFE: the native batch delete can die midway, and
  // the old all-or-nothing rollback deleted the copies of already-deleted
  // originals — destroying the only remaining copy of those photos. Copies
  // whose original is CONFIRMED gone stay imported; only survivors' copies
  // roll back (the photos stay in the gallery exactly as they were).
  const deleteOutcome = await deleteFromGalleryWithSurvivors(assetIds);
  const survivorIds = new Set(deleteOutcome.survivors);
  const keptCopies: { uri: string; overCap: boolean; unsealed: boolean }[] = [];
  const rolledBackCopies: string[] = [];
  copied.forEach((c, index) => {
    if (survivorIds.has(assetIds[index])) {
      rolledBackCopies.push(c.uri);
    } else {
      keptCopies.push(c);
    }
  });
  outcome.leftUnencrypted = keptCopies.filter((c) => c.overCap || c.unsealed === true).length;
  for (const uri of rolledBackCopies) {
    deleteVaultEntry(uri);
  }
  outcome.imported = keptCopies.length;
  outcome.failed += rolledBackCopies.length;
  outcome.denied = keptCopies.length === 0 && rolledBackCopies.length > 0;
  if (rolledBackCopies.length > 0) {
    appendErrorLog({
      message: `[mediaVault] image originals delete incomplete (kept ${keptCopies.length} copies, rolled back ${rolledBackCopies.length})`,
      at: Date.now(),
    });
  }
  return outcome;
}

/** Exports a vault file back into the phone gallery (un-hide). v4.2 —
 *  encrypted entries are decrypted to an app-cache temp file first (the
 *  gallery needs a real file).
 *  H-10 note (تقرير المرحلة 6): the IMMEDIATE delete is safe HERE only
 *  because createAssetAsync fully copies the file into MediaStore before
 *  it resolves — unlike the share sheet, whose receiver may still be
 *  reading when shareAsync resolves.
 *  M3 (review) — "fully copies" is now PROVEN, not assumed:
 *  exportPrivateToGallery reads the new asset back and compares its size, so
 *  the temp is dropped only after a verified export. On any failure the temp
 *  stays (the vault entry itself is never touched) and the age-gated vault
 *  temp sweep owns it. */
export async function exportVaultEntryToGallery(uri: string): Promise<boolean> {
  let tempUri: string | null = null;
  let verified = false;
  try {
    tempUri = await decryptToTempFile(uri);
    await exportPrivateToGallery(tempUri);
    verified = true;
    return true;
  } catch (error) {
    appendErrorLog({
      message: `[mediaVault] export failed: ${(error as Error).message}`,
      at: Date.now(),
    });
    return false;
  } finally {
    if (verified && tempUri != null && tempUri !== uri) {
      deleteTempFile(tempUri);
    }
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
