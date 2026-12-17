/**
 * 8.3.0 — the storage-root model (PURE, no device APIs).
 *
 * Two roots exist for the app's own media:
 *  - `internal`: the app sandbox (Paths.document), invisible to every other app;
 *  - `external`: ONE neutral dot-folder on the shared volume,
 *    `<primaryExternalRoot>/.sys_data_01/`, reachable only because the user
 *    granted «All files access» (MANAGE_EXTERNAL_STORAGE).
 *
 * The external folder is deliberately anonymous: its name says nothing about
 * MyReels or Weather, and every subfolder carries a 0-byte `.nomedia` so
 * Android's MediaStore never indexes a single byte of it.
 *
 * What may live outside: ONLY encrypted blobs (`.mrlv` videos, and — behind an
 * opt-in pass that is OFF by default — encrypted `.mrlc` vault photos). Every
 * plaintext item (the hold folder, unencrypted videos, unencrypted photos over
 * 50 MiB, the trash) stays in the sandbox: a dot-folder is still readable by a
 * file manager, and a dot-folder is no place for a plaintext original.
 */

export type StorageRoot = 'internal' | 'external';

/** Name of the neutral external folder. Never mentions the app. */
export const EXTERNAL_VAULT_DIR_NAME = '.sys_data_01';

/** The areas that can live outside (encrypted blobs only). */
export type ExternalArea = 'vault' | 'private' | 'vault-images';

/** Neutral subfolder per area: one letter, no meaning to a stranger. */
const SUBDIR_BY_AREA: Record<ExternalArea, string> = {
  vault: 'v',
  private: 'p',
  'vault-images': 'i',
};

/** Every external subfolder, so a probe can never forget a new one. */
export const EXTERNAL_SUBDIRS: readonly string[] = Object.values(SUBDIR_BY_AREA);

/** The empty file written before any media, so MediaStore skips the folder. */
export const NOMEDIA_NAME = '.nomedia';

/** Free space that must remain after a migration, besides the copies. */
export const MIGRATION_SAFETY_MARGIN_BYTES = 500 * 1024 * 1024;

/** Suffix of the temp file a migration writes before it verifies and renames. */
export const MIGRATION_PART_SUFFIX = '.part';

export function externalSubdirName(area: ExternalArea): string {
  return SUBDIR_BY_AREA[area];
}

/** The external area for a private video area, or null for areas that stay. */
export function externalAreaForPrivateArea(area: string): ExternalArea | null {
  if (area === 'vault') {
    return 'vault';
  }
  if (area === 'private') {
    return 'private';
  }
  return null;
}

/** Trailing slashes removed, so one base compares equal to its own uri. */
export function normalizeBaseUri(base: string): string {
  return String(base ?? '')
    .trim()
    .replace(/\/+$/, '');
}

/** `/storage/emulated/0` -> `file:///storage/emulated/0` (idempotent). */
export function toFileUri(path: string): string {
  const raw = String(path ?? '').trim();
  if (raw === '') {
    return '';
  }
  if (raw.startsWith('file://')) {
    return normalizeBaseUri(raw);
  }
  return normalizeBaseUri(`file://${raw.startsWith('/') ? '' : '/'}${raw}`);
}

/**
 * `file:///storage/emulated/0/x` -> `/storage/emulated/0/x`.
 *
 * 8.3.1 — expo-file-system speaks file uris, but the native StatFs helper takes
 * a real filesystem path. Handing it the uri made it stat `file:/storage/…`,
 * which does not exist, so every free-space reading was NaN and the migration
 * screen claimed the phone had 0 MB free.
 */
export function toFilesystemPath(uri: string): string {
  const raw = normalizeBaseUri(uri);
  if (!raw.startsWith('file://')) {
    return raw;
  }
  const path = raw.slice('file://'.length);
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** `<base>/.sys_data_01` — the neutral root, whether or not `base` already has it. */
export function externalRootPath(externalBase: string): string {
  const base = normalizeBaseUri(externalBase);
  if (base === '') {
    return '';
  }
  return base.endsWith(`/${EXTERNAL_VAULT_DIR_NAME}`)
    ? base
    : `${base}/${EXTERNAL_VAULT_DIR_NAME}`;
}

/** `<base>/.sys_data_01/<v|p|i>` — normalized, no trailing slash. */
export function externalDirPath(externalBase: string, area: ExternalArea): string {
  const root = externalRootPath(externalBase);
  return root === '' ? '' : `${root}/${SUBDIR_BY_AREA[area]}`;
}

/** Is this uri inside the external vault root (any subfolder)? */
export function isExternalVaultUri(uri: string, externalBase: string): boolean {
  if (!uri || !externalBase) {
    return false;
  }
  const root = externalRootPath(externalBase);
  if (root === '') {
    return false;
  }
  return normalizeBaseUri(uri).startsWith(`${root}/`);
}

/** Do two uris live on the same root (both external, or both internal)? */
export function sameStorageRoot(a: string, b: string, externalBase: string): boolean {
  return isExternalVaultUri(a, externalBase) === isExternalVaultUri(b, externalBase);
}

/**
 * The name an encrypted blob gets on the shared volume.
 *
 * Opaque on purpose: the original title is NOT authenticated in the MRLV
 * header, so it must never appear on disk. Derived from the video id, which
 * makes a resumed migration write the same name again instead of a second copy.
 */
export function buildOpaqueEncryptedFilename(videoId: string, suffix: string): string {
  const safe = String(videoId ?? '')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 48);
  const ext = suffix.startsWith('.') ? suffix : `.${suffix}`;
  return `m_${safe || 'blob'}${ext}`;
}

export type MigrationMode = 'copy-all' | 'per-file';

/** The fields of a library row the migration cares about. */
export type MigrationRowLike = {
  id: string;
  uri: string;
  size_bytes?: number | null;
  is_encrypted?: number;
  is_missing?: number;
  storage?: string;
};

/**
 * Is this row a file the migration may move?
 *
 * Encrypted, present, app-private, and still on the INTERNAL root. Everything
 * else is out of scope on purpose: an unencrypted video is plaintext and stays
 * in the sandbox, a missing row has no file, and a row already pointing at the
 * external folder is done.
 */
export function isMigrationCandidate(row: MigrationRowLike, externalBase: string): boolean {
  return (
    row.is_encrypted === 1 &&
    row.is_missing !== 1 &&
    row.storage === 'private' &&
    typeof row.uri === 'string' &&
    row.uri.length > 0 &&
    !isExternalVaultUri(row.uri, externalBase)
  );
}

/** Candidates, smallest first (a partial run finishes the cheap ones). */
export function selectMigrationCandidates<T extends MigrationRowLike>(
  rows: readonly T[],
  externalBase: string,
): { id: string; uri: string; sizeBytes: number }[] {
  return rows
    .filter((row) => isMigrationCandidate(row, externalBase))
    .map((row) => ({
      id: row.id,
      uri: row.uri,
      sizeBytes: typeof row.size_bytes === 'number' ? Math.max(0, row.size_bytes) : 0,
    }))
    .sort((a, b) => a.sizeBytes - b.sizeBytes || (a.id < b.id ? -1 : 1));
}

/**
 * Free space a migration needs on the DESTINATION volume.
 *
 *  - `copy-all` (the default): every unmigrated byte is copied while the
 *    internal originals stay in place, so the whole set must fit at once;
 *  - `per-file` (manual only): one file is copied, verified and its original
 *    deleted before the next, so the largest single file plus the margin is
 *    enough.
 * Both keep a fixed 500 MiB margin so the phone never fills to the brim.
 */
export function requiredFreeBytesForMigration(
  mode: MigrationMode,
  unmigratedTotalBytes: number,
  largestFileBytes: number,
): number {
  const total = Number.isFinite(unmigratedTotalBytes) ? Math.max(0, unmigratedTotalBytes) : 0;
  const largest = Number.isFinite(largestFileBytes) ? Math.max(0, largestFileBytes) : 0;
  if (mode === 'per-file') {
    return Math.ceil(largest * 1.2) + MIGRATION_SAFETY_MARGIN_BYTES;
  }
  return Math.floor(total) + MIGRATION_SAFETY_MARGIN_BYTES;
}

/** Bytes still missing for the plan; NaN free space reads as "cannot tell". */
export function missingBytesFor(requiredBytes: number, freeBytes: number): number {
  if (!Number.isFinite(freeBytes)) {
    return Math.max(0, requiredBytes);
  }
  return Math.max(0, Math.ceil(requiredBytes - freeBytes));
}
