/**
 * v3.5 — the app-private media vault (pure logic).
 *
 * Two sandbox areas, filled ONLY by an explicit in-app "add" button:
 * - images: photos copied out of the gallery, originals deleted after a
 *   verified copy (invisible to every other app from then on),
 * - files:  arbitrary documents picked via the system document picker.
 *
 * Neither area is ever scanned by the library sync (mediaSync only reads
 * MediaStore VIDEO rows), so nothing here can show up in the reels feed —
 * that exclusion is structural, not a filter that could regress.
 *
 * This module is pure and unit-tested; the file plumbing lives in
 * services/mediaVault.ts.
 */

export type VaultKind = 'images' | 'files';

/** Directory names under the app sandbox (Paths.document). Deliberately NOT
 * part of PrivateArea in privateStore.ts: the v3.3 orphan sweep iterates the
 * video areas only, and these vaults keep no DB rows by design. */
export function vaultDirName(kind: VaultKind): string {
  return kind === 'images' ? 'myreels-vault-images' : 'myreels-vault-files';
}

/** Validates the /vault/[kind] route parameter (unknown -> null). */
export function vaultKindFromParam(param: string | undefined | null): VaultKind | null {
  return param === 'images' || param === 'files' ? param : null;
}

/**
 * Extracts the MediaStore row id from an Android media content uri, when the
 * picker handed us the REAL original (not a cache copy):
 *   content://media/external/images/media/4821  ->  '4821'
 * Returns null for every other provider (downloads, external storage, file
 * managers…) — those originals cannot be deleted programmatically by design.
 */
export function mediaIdFromContentUri(uri: string): string | null {
  if (!uri.startsWith('content://media/')) {
    return null;
  }
  const lastSegment = uri.split('/').pop() ?? '';
  return /^\d+$/.test(lastSegment) ? lastSegment : null;
}

const IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'heic',
  'heif',
  'bmp',
  'dng',
]);

/** Lowercased extension without the dot ('' when none). */
export function fileExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : '';
}

export function isImageFilename(filename: string): boolean {
  return IMAGE_EXTENSIONS.has(fileExtension(filename));
}

/** Semantic file categories -> launcher icons in the vault file list. */
export type VaultFileCategory =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'archive'
  | 'code'
  | 'doc'
  | 'file';

const CATEGORY_EXTENSIONS: Record<VaultFileCategory, string[]> = {
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'bmp', 'dng', 'svg'],
  video: ['mp4', 'mkv', 'avi', 'mov', 'webm', '3gp', 'm4v', 'flv'],
  audio: ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'flac', 'opus', 'amr'],
  pdf: ['pdf'],
  archive: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'],
  code: ['js', 'ts', 'tsx', 'jsx', 'py', 'java', 'json', 'xml', 'html', 'css', 'sh'],
  doc: ['txt', 'md', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'csv', 'rtf'],
  file: [],
};

export function vaultFileCategory(filename: string): VaultFileCategory {
  const ext = fileExtension(filename);
  for (const [category, extensions] of Object.entries(CATEGORY_EXTENSIONS) as [
    VaultFileCategory,
    string[],
  ][]) {
    if (extensions.includes(ext)) {
      return category;
    }
  }
  return 'file';
}

/** Arabic-friendly byte size ("١٢ م.ب" style digits are NOT used — the rest of
 * the app prints Latin digits, keep it consistent). */
export function formatVaultBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** Vault listing sort: newest first, then by filename (stable tie-break). */
export function sortVaultEntries<T extends { addedAtMs: number; filename: string }>(
  entries: T[],
): T[] {
  return [...entries].sort((a, b) => {
    if (b.addedAtMs !== a.addedAtMs) {
      return b.addedAtMs - a.addedAtMs;
    }
    return a.filename.localeCompare(b.filename, 'ar');
  });
}
