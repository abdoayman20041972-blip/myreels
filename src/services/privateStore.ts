import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { toError } from '../domain/toError';
import * as LegacyFS from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';
import { createVideoPlayer, type VideoPlayer } from 'expo-video';
import { privateAreaDirName, type PrivateArea } from '../domain/privateAreas';
import {
  NOMEDIA_NAME,
  externalAreaForPrivateArea,
  externalDirPath,
  externalRootPath,
  isExternalVaultUri,
} from '../domain/storageRoot';
import { judgeCopy } from '../domain/copyIntegrity';
import { sanitizeFilename } from '../domain/filename';
import { appendErrorLog } from '../ui/errorLog';
import { canUseNextMediaApi } from '../domain/mediaIds';
import { withSystemDialogGuard } from '../state/uiStore';
import { hasAllFilesAccess } from './permissions';
import { getStorageTargetMode } from './storageSettings';
import { currentExternalBase } from './externalBase';
import { ensureDirectory } from './externalFs';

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

export type { PrivateArea };

const MIN_VIDEO_BYTES = 1024;

const areaDirName = privateAreaDirName;

/** The (created-on-demand) private directory for an area. */
function privateDir(area: PrivateArea): Directory {
  const dir = new Directory(Paths.document, areaDirName(area));
  if (!dir.exists) {
    dir.create({ idempotent: true });
  }
  return dir;
}

/**
 * The private directory for an area WITHOUT creating it — for read-only
 * sweeps that must not materialize empty folders for areas never used.
 */
export function privateDirIfExisting(area: PrivateArea): Directory | null {
  const dir = new Directory(Paths.document, areaDirName(area));
  return dir.exists ? dir : null;
}

/** 'clip.mp4' -> 'clip (2).mp4' -> … until nothing on disk collides. */function uniqueNameIn(dir: Directory, filename: string): string {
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

/** One chunk of a cross-volume copy (both roots are file:// paths). */
const CROSS_ROOT_CHUNK_BYTES = 1024 * 1024;

/**
 * Writes the 0-byte `.nomedia` marker into an external folder. Android's
 * MediaStore skips a folder that carries one, so nothing inside it is ever
 * indexed or shown in a gallery app. Idempotent, best effort.
 */
export function ensureNomediaFile(dir: Directory): boolean {
  try {
    const marker = new File(dir, NOMEDIA_NAME);
    if (!marker.exists) {
      // A NEW file on the shared volume fails expo-file-system's WRITE gate
      // (it reads File.canWrite() of the file itself), so the folder creates
      // it. In the sandbox both paths work; this one works in both places.
      try {
        dir.createFile(NOMEDIA_NAME, 'text/plain');
      } catch (error) {
        // A concurrent run may have written it between the check and the call.
        if (!marker.exists) {
          throw error;
        }
      }
    }
    if (!marker.exists) {
      // A directory sitting at the marker's name: createFile returns without
      // creating, so the folder would be indexed by MediaStore with nothing
      // said anywhere.
      appendErrorLog({
        message: `[privateStore] .nomedia is not a file in: ${dir.uri}`,
        at: Date.now(),
      });
    }
    return marker.exists;
  } catch (error) {
    appendErrorLog({
      message: `[privateStore] .nomedia could not be written: ${toError(error).message}`,
      at: Date.now(),
    });
    return false;
  }
}

/**
 * 8.3.0 — the external video directory for an area, or null when it cannot be
 * used right now (no grant, no base uri, the folder cannot be created).
 * Callers fall back to app-private storage on null: never a hard failure.
 */
export async function externalVideoDir(area: PrivateArea): Promise<Directory | null> {
  const extArea = externalAreaForPrivateArea(area);
  if (!extArea || !hasAllFilesAccess()) {
    return null;
  }
  const base = await currentExternalBase();
  if (!base) {
    return null;
  }
  try {
    // `Directory.create()` cannot make a folder on the shared volume: its WRITE
    // gate reads File.canWrite() of the folder that is not there yet.
    const dir = ensureDirectory(externalDirPath(base, extArea));
    if (!dir) {
      // ensureDirectory answers null instead of throwing, so the catch below
      // never sees this: without a line here a new video silently encrypts into
      // the sandbox while the user believes it is on the shared volume.
      appendErrorLog({
        message: `[privateStore] external dir unavailable: ${externalDirPath(base, extArea)}`,
        at: Date.now(),
      });
      return null;
    }
    ensureNomediaFile(dir);
    return dir;
  } catch (error) {
    appendErrorLog({
      message: `[privateStore] external dir unusable: ${toError(error).message}`,
      at: Date.now(),
    });
    return null;
  }
}

/**
 * 8.3.0 — where a video area lives TODAY.
 *
 * External only when he migrated AND the grant is live AND the folder probes
 * OK; app-private in every other case (including a revoked permission, which
 * must never make the app write to a path it cannot read back).
 */
export async function targetVideoDir(area: PrivateArea): Promise<Directory> {
  if (area === 'vault' || area === 'private') {
    if ((await getStorageTargetMode()) === 'external') {
      const ext = await externalVideoDir(area);
      if (ext) {
        return ext;
      }
    }
  }
  return privateDir(area);
}

/** The external vault root (`…/.sys_data_01`), or null when unusable. */
export async function externalRootDirectory(): Promise<Directory | null> {
  if (!hasAllFilesAccess()) {
    return null;
  }
  const base = await currentExternalBase();
  if (!base) {
    return null;
  }
  try {
    const dir = ensureDirectory(externalRootPath(base));
    if (!dir) {
      appendErrorLog({
        message: `[privateStore] external root unavailable: ${externalRootPath(base)}`,
        at: Date.now(),
      });
      return null;
    }
    ensureNomediaFile(dir);
    return dir;
  } catch {
    return null;
  }
}

/** True when this uri sits on the shared volume rather than in the sandbox. */
export async function isOnExternalRoot(uri: string): Promise<boolean> {
  // 8.3.1 — never a bare stored value: it is unwritten until a migration is
  // «done», and a false here sends a shared-volume file down the plain move().
  const base = await currentExternalBase();
  return base != null && isExternalVaultUri(uri, base);
}

/**
 * Copies a file across mounts (internal <-> external) in 1 MiB chunks, verifies
 * the byte count, and only then unlinks the source. A `move()` across volumes
 * is not the same operation: it can leave a truncated destination with no
 * source, which for an encrypted blob means a lost video.
 */
async function copyAcrossRoots(sourceUri: string, target: File): Promise<void> {
  const source = new File(sourceUri);
  const expected = source.size ?? 0;
  if (!(expected > 0)) {
    throw new Error('source is empty or unreadable');
  }
  if (!target.exists) {
    target.create();
  }
  const reader = source.open(FileMode.ReadOnly);
  const writer = target.open(FileMode.Truncate);
  try {
    let offset = 0;
    for (;;) {
      reader.offset = offset;
      const chunk = await reader.readBytes(CROSS_ROOT_CHUNK_BYTES);
      if (chunk.length === 0) {
        break;
      }
      await writer.writeBytes(chunk);
      offset += chunk.length;
    }
  } catch (error) {
    // 8.3.6 — a write that dies half way (a full disk is the common one) used to
    // leave the partial target behind; the orphan sweep then parked it in the
    // hold folder and it was counted as the user's data. Drop it here.
    try {
      writer.close();
    } catch {
      // best effort
    }
    try {
      target.delete();
    } catch {
      // best effort: the caller keeps its source either way
    }
    throw error;
  } finally {
    try {
      reader.close();
      writer.close();
    } catch {
      // best effort: a closed handle cannot be closed twice
    }
  }
  const written = target.size ?? 0;
  if (written !== expected) {
    try {
      target.delete();
    } catch {
      // best effort: the caller keeps its source either way
    }
    throw new Error(`cross-volume copy is short (${written} of ${expected} bytes)`);
  }
  source.delete();
}

/** Is this uri inside the app's own sandbox (documents or cache)? */
function isInsideSandbox(uri: string): boolean {
  const prefixes: string[] = [];
  for (const dir of [Paths.document, Paths.cache]) {
    try {
      const base = dir?.uri;
      if (typeof base === 'string' && base.length > 0) {
        prefixes.push(base.replace(/\/+$/, ''));
      }
    } catch {
      // a harness without that directory: just skip it
    }
  }
  return prefixes.some((prefix) => uri === prefix || uri.startsWith(`${prefix}/`));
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
  // 8.3.0 — an encrypted blob may sit on the shared volume while the trash and
  // every plaintext area stay in the sandbox: that move crosses mounts and is
  // a verified copy + unlink, never a plain move().
  // 8.3.1 — the test is «is the source inside the sandbox?», not «is the base
  // known?». A shared-volume file must never reach move() just because the
  // stored base happened to be empty: a cross-mount move() can leave a
  // truncated destination with no source at all.
  if ((await isOnExternalRoot(uri)) || !isInsideSandbox(uri)) {
    await copyAcrossRoots(uri, target);
  } else {
    await new File(uri).move(target);
  }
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
 * v3.2 — integrity gate for a private copy. The gallery ORIGINAL is only
 * deleted after this function returns, so a truncated/partial copy used to
 * become the app's ONLY copy: sound track lost, moov index cut, ExoPlayer
 * stuttering or native-crashing the whole app (the exact "duplicate without
 * sound" + "video that exits the app" symptoms).
 *
 * Accepts a copy only when at least one strong signal confirms it is whole:
 *  1. byte size identical to the source (a file copy is exact — truncation
 *     always changes the size), or
 *  2. probed duration within tolerance of the MediaStore duration.
 * 8.0.0: when NOTHING can be verified (no source size AND no usable duration),
 * whatever the video length, the copy is rejected — the row stays a gallery row
 * and nothing is lost.
 */
async function verifyCopyIntegrity(
  source: string,
  target: File,
  expectedDurationSec: number,
): Promise<{ ok: boolean; reason?: string }> {
  let sourceBytes: number | null = null;
  try {
    // content:// is tried too: the File API can often size a provider uri.
    sourceBytes = new File(source).size;
  } catch {
    sourceBytes = null; // content:// or vanished — size unverifiable
  }
  const expectedMs = Math.round((expectedDurationSec || 0) * 1000);
  const probeMs = await probeDurationMs(target.uri);
  let copyBytes: number | null = null;
  try {
    copyBytes = target.size ?? null;
  } catch {
    copyBytes = null;
  }
  return judgeCopy({ copyBytes, sourceBytes, probeMs, expectedMs });
}

/**
 * Copies a GALLERY asset into a private area ('vault' or 'private').
 * `getAssetInfoAsync().localUri` gives the real file path behind the
 * content:// uri (the same trick share.ts has used since v2.0); the copy is
 * the async native one so a big file never blocks the JS thread. Throws when
 * the copy cannot be produced or fails the v3.2 integrity gate — the caller
 * aborts the move and nothing is lost.
 *
 * v5.7 — `fallbackUri`: on devices where getAssetInfoAsync throws for every
 * row (its native side re-reads the file and resolves full EXIF — needs the
 * ACCESS_MEDIA_LOCATION permission we block on purpose, and cloud-synced /
 * OEM-mangled rows fail it too; see the v3.6 note in mediaVault.ts), the
 * caller's own content:// address is used instead — the new File API copies
 * straight from content providers (the exact pattern the v3.6 photo-import
 * fix proved). Without a fallback the hide / «خاص بالتطبيق» move failed for
 * EVERY selected video on such devices.
 */
export async function copyGalleryFileToPrivate(
  assetId: string,
  filename: string,
  area: 'vault' | 'private' | 'trash',
  fallbackUri?: string | null,
): Promise<{ uri: string; filename: string }> {
  let source: string;
  let sourceDurationSec = 0;
  try {
    const info = await MediaLibrary.getAssetInfoAsync(assetId);
    source = info.localUri ?? info.uri;
    sourceDurationSec = info.duration ?? 0;
  } catch (error) {
    if (!fallbackUri) {
      throw toError(error);
    }
    appendErrorLog({
      message: `[privateStore] getAssetInfoAsync failed for ${assetId} — copying from the fallback uri (${(error as Error).message})`,
      at: Date.now(),
    });
    source = fallbackUri;
  }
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
    throw toError(error);
  }
  const rejectCopy = (reason: string): never => {
    appendErrorLog({
      message: `[privateStore] ${area} copy rejected: ${reason}`,
      at: Date.now(),
    });
    try {
      if (target.exists) {
        target.delete();
      }
    } catch {
      /* best effort */
    }
    throw new Error(`${area} copy rejected: ${reason}`);
  };
  if (!target.exists || target.size < MIN_VIDEO_BYTES) {
    rejectCopy('too small to be a video');
  }
  const verified = await verifyCopyIntegrity(source, target, sourceDurationSec);
  if (!verified.ok) {
    rejectCopy(verified.reason ?? 'integrity check failed');
  }
  return { uri: target.uri, filename: name };
}

/**
 * 8.2.2 — THE ONLY WAY TO DELETE MEDIA THIS APP DOES NOT OWN.
 *
 * `MediaLibrary.deleteAssetsAsync` (the legacy expo API) deletes by calling
 * `ContentResolver.delete()` on each row. Scoped storage refuses that for a row
 * another app created, so a TikTok video (TikTok owns its row) can never be
 * deleted through it, and no dialog is ever shown. The package ships a NEW API,
 * `expo-media-library/next`, whose delete goes through
 * `MediaStore.createDeleteRequest` and raises the ONE system consent dialog
 * that lets an app remove media it does not own.
 *
 * Loaded lazily and defensively: if the module is not in this build (or the
 * platform is not Android) the caller keeps the legacy behaviour instead of
 * losing every delete.
 */
type NextMediaAssetModule = {
  Asset: {
    new (id: string): unknown;
    delete(assets: unknown[]): Promise<boolean | void>;
  };
};

function nextMediaAssetModule(): NextMediaAssetModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-media-library/next') as NextMediaAssetModule;
    return typeof mod?.Asset?.delete === 'function' ? mod : null;
  } catch {
    return null;
  }
}

/** Throws when the next API is missing, so the caller can fall back. */
async function deleteViaSystemConsent(assetIds: string[]): Promise<boolean> {
  const mod = nextMediaAssetModule();
  if (!mod) {
    throw new Error('expo-media-library/next is unavailable');
  }
  const assets = assetIds.map((id) => new mod.Asset(id));
  // The dialog "backgrounds" the app for a moment: never re-engage the lock.
  const confirmed = await withSystemDialogGuard(() => mod.Asset.delete(assets));
  // Only an explicit true confirms the batch (same rule as the legacy call).
  return confirmed === true;
}

type GalleryDeleteOutcome = {
  /** Ids confirmed gone from MediaStore — or unverifiable while the delete
   *  call itself positively confirmed the batch (M4). */
  deleted: string[];
  /** Ids still alive in MediaStore — callers holding private copies must
   *  roll back exactly THESE and keep every other copy (v5.7). */
  survivors: string[];
};

/**
 * v5.7 — deletes gallery assets and reports, PER ID, what actually
 * happened. The native `deleteAssets` walks the batch id-by-id and throws on
 * the FIRST failure, so "3 of 20 deleted, then error" is a real shape; the
 * old all-or-nothing contract made callers delete the private copies of
 * already-deleted originals — destroying the user's only remaining copy.
 *
 * Never throws: a denied system dialog simply reports every id as a
 * survivor. Callers that keep private copies (hide / app-only / vault
 * imports / the hidden→vault migration) MUST use this and roll back only
 * `survivors`.
 */
export async function deleteFromGalleryWithSurvivors(
  assetIds: string[],
): Promise<GalleryDeleteOutcome> {
  if (assetIds.length === 0) {
    return { deleted: [], survivors: [] };
  }
  // M4 (review) — whether the DELETE call POSITIVELY CONFIRMED the batch
  // decides how an UNVERIFIABLE probe is read below (see survivingAssetIds).
  // `deleteAssetsAsync` is documented as "fulfils with true if the assets
  // were successfully deleted", so only an explicit `true` is a confirmation:
  // false, a throw, or anything else (undefined from an OEM wrapper, a
  // non-boolean native bridge) leaves every probe-throwing id a SURVIVOR.
  let deleteConfirmed = false;
  // 8.2.2 — the system CONSENT dialog first: it is the only route that can
  // remove a row this app does not own (see deleteViaSystemConsent). When that
  // API is not in the build it throws and we keep the old behaviour.
  // 8.3.6 — the next API only understands a full media URI. The ids this app
  // stores come from the picker and are bare MediaStore ids, so every call was
  // rejected with "All requested items must be referenced by specific ID" and
  // filled the error log for nothing: the legacy call below is what deletes.
  // Only a batch that is already made of media uris goes to the next API.
  let consentAttempted = false;
  if (canUseNextMediaApi(assetIds)) {
    try {
      consentAttempted = true;
      deleteConfirmed = await deleteViaSystemConsent(assetIds);
      if (!deleteConfirmed) {
        appendErrorLog({
          message: '[privateStore] the system delete dialog did not confirm the batch',
          at: Date.now(),
        });
      }
    } catch (error) {
      consentAttempted = false;
      appendErrorLog({
        message: `[privateStore] system-consent delete unavailable: ${(error as Error).message}`,
        at: Date.now(),
      });
    }
  }
  if (!consentAttempted) {
    try {
      const ok = await withSystemDialogGuard(() => MediaLibrary.deleteAssetsAsync(assetIds));
      if (ok === true) {
        deleteConfirmed = true;
      } else {
        appendErrorLog({
          message: `[privateStore] deleteAssetsAsync did not confirm the delete (returned ${String(ok)})`,
          at: Date.now(),
        });
      }
    } catch (error) {
      // Which ids died before the throw is answered by the re-query below —
      // the batch is NOT assumed all-or-nothing.
      appendErrorLog({
        message: `[privateStore] deleteAssetsAsync threw: ${(error as Error).message}`,
        at: Date.now(),
      });
    }
  }
  const survivors = await survivingAssetIds(assetIds, deleteConfirmed);
  const survivorSet = new Set(survivors);
  const deleted = assetIds.filter((id) => !survivorSet.has(id));
  if (survivors.length > 0) {
    appendErrorLog({
      message: `[privateStore] delete incomplete: ${survivors.length}/${assetIds.length} still in MediaStore`,
      at: Date.now(),
    });
  }
  return { deleted, survivors };
}

/**
 * Deletes gallery assets and REFUSES to believe it succeeded until
 * MediaStore confirms. Throws when:
 *  - the system dialog was denied/cancelled, or
 *  - deleteAssetsAsync resolved `false` (some OEM builds do this instead of
 *    throwing on partial failures), or
 *  - a post-delete re-query still finds any of the ids alive and un-trashed.
 *
 * v5.7 — thin strict wrapper over deleteFromGalleryWithSurvivors for callers
 * with NOTHING to roll back (leak cleanup, delete recovery, explicit
 * device deletes): "anything survived" stays an error for them.
 *
 *  v3.2 — this is the ROOT fix for the Google-Photos leak: the caller flips
 *  DB rows to `private` BEFORE this call, so a silently-ignored failure used
 *  to leave the gallery ORIGINAL alive (visible to every app) while the app
 *  displayed its sandbox copy as "خاص بالتطبيق". A throw now rolls the whole
 *  gallery part back.
 *
 *  v3.0 note kept: guarded — the Android 13+ confirm dialog "backgrounds" the
 *  app for a moment, which must NEVER re-engage the app lock.
 */
export async function deleteFromGallery(assetIds: string[]): Promise<void> {
  const { survivors } = await deleteFromGalleryWithSurvivors(assetIds);
  if (survivors.length > 0) {
    throw new Error(
      `gallery delete incomplete (${survivors.length} of ${assetIds.length} survived)`,
    );
  }
}

/** Ids of `assetIds` that still exist in MediaStore and are NOT trashed.
 *  Android 13+ routes approved deletions through the trash — a trashed asset
 *  is gone from every gallery app, so it counts as deleted.
 *
 *  H-02 (تقرير المرحلة 6) — the probe truth table on Android
 *  (expo-media-library): an asset that is REALLY GONE makes
 *  `getAssetInfoAsync` RESOLVE `null` (the native cursor comes back empty),
 *  while a BROKEN QUERY — the documented broken-device shape where the
 *  EXIF re-read fails for every row — THROWS. The old code mapped BOTH to
 *  "deleted", so on such a device a DENIED/failed delete was reported as
 *  success and the originals stayed exposed in the gallery while the app
 *  claimed privacy.
 *
 *  Now:
 *  - resolves `null`, or an asset flagged trashed → DELETED (deterministic);
 *  - resolves a live asset → SURVIVOR;
 *  - THROWS → SURVIVOR unless the delete call POSITIVELY CONFIRMED the batch
 *    (M4 — «لا ادعاء خصوصية غير محققة»: a probe that cannot answer is not an
 *    answer, so an unverifiable asset is never counted as deleted on the
 *    strength of a delete call that merely "did not fail").
 *
 *    The one exception is a batch the API explicitly confirmed (`true`): there
 *    the v5.7 anti-rollback rule still wins, because a flaky probe must never
 *    roll back a REAL delete and destroy the user's only copy — the sync
 *    leak-guard owns any survivor that hides. */
async function survivingAssetIds(assetIds: string[], deleteConfirmed: boolean): Promise<string[]> {
  if (assetIds.length === 0) {
    return [];
  }
  const results = await Promise.all(
    assetIds.map(async (id): Promise<string | null> => {
      try {
        const info = await MediaLibrary.getAssetInfoAsync(id, {
          shouldDownloadFromNetwork: false,
        });
        if (info == null) {
          return null; // cursor empty — deterministically gone from MediaStore
        }
        if ((info as MediaLibrary.Asset & { isTrashed?: boolean }).isTrashed !== true) {
          return id;
        }
        return null; // trashed = deleted as far as every gallery app is concerned
      } catch {
        // The QUERY itself failed (EXIF/permission/IO). Unverifiable: only a
        // delete call that confirmed the batch may read this as deleted.
        return deleteConfirmed ? null : id;
      }
    }),
  );
  return results.filter((id): id is string => id != null);
}

/** Best-effort byte size of a local file (sandbox path or provider uri).
 *  null when it cannot be read — callers must read null as "unproven". */
export function localFileSize(uri: string): number | null {
  try {
    const size = new File(uri).size;
    return typeof size === 'number' && size > 0 ? size : null;
  } catch {
    return null;
  }
}

/**
 * Exports a private file back into the phone gallery. Returns the FULL asset
 * info (id, uri, duration, dimensions, album) of the newly created asset.
 * v3.0: guarded the same way as deleteFromGallery — some OEM builds flash a
 * system sheet during createAssetAsync, and that must not lock the app.
 *
 * M3 (review) — READ THE ASSET BACK BEFORE ANYONE DELETES THE SOURCE. The
 * export used to create the asset and hand it straight back, so the caller
 * dropped the sandbox copy on the strength of the create call alone: a
 * half-written/empty MediaStore entry (or a provider that copied nothing)
 * left a broken gallery row and NO original. The new asset is now read back
 * out of MediaStore and its size compared with the file we exported; anything
 * that cannot be proven (unknown source size, unreadable asset, mismatch)
 * THROWS, and the caller keeps its copy. The asset itself is never deleted
 * here — a duplicate in the gallery is recoverable, a missing original is not.
 */
export async function exportPrivateToGallery(
  uri: string,
): Promise<MediaLibrary.Asset & { albumId?: string | null }> {
  const sourceBytes = localFileSize(uri);
  const asset = await withSystemDialogGuard(() => MediaLibrary.createAssetAsync(uri));
  let info: MediaLibrary.AssetInfo | MediaLibrary.Asset = asset;
  try {
    info = (await MediaLibrary.getAssetInfoAsync(asset.id)) ?? asset;
  } catch {
    info = asset; // metadata probe failed — the read-back below still tries
  }
  const probeUri = (info as MediaLibrary.AssetInfo).localUri ?? info.uri ?? asset.uri;
  const assetBytes = localFileSize(probeUri);
  if (sourceBytes == null || assetBytes == null || assetBytes !== sourceBytes) {
    const reason =
      sourceBytes == null
        ? 'source size unknown'
        : assetBytes == null
          ? 'asset size unreadable'
          : `size mismatch (asset ${assetBytes}, source ${sourceBytes})`;
    appendErrorLog({
      message: `[privateStore] gallery export unverified: ${reason}`,
      at: Date.now(),
    });
    // 8.3.6 — the asset WAS created before the read-back disagreed: say so, so
    // the caller can tell the user their video is visible in the gallery
    // instead of only «export failed».
    throw new Error(
      `gallery export unverified: ${reason} — the gallery copy was created and is visible`,
    );
  }
  return info;
}

/**
 * Best-effort duration probe: a detached expo-video player loads the local
 * file's metadata and reports its duration. Resolves 0 on timeout/error —
 * the feed back-fills the duration on first playback anyway.
 */
function probeDurationMs(uri: string, timeoutMs = 8000): Promise<number> {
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
