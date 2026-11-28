/**
 * v3.5 — the app-private media vault (pure logic).
 *
 * One sandbox area (private images), filled ONLY by an explicit in-app "add"
 * button: photos copied out of the gallery, originals deleted after a
 * verified copy (invisible to every other app from then on).
 *
 * The area is never scanned by the library sync (mediaSync only reads
 * MediaStore VIDEO rows), so nothing here can show up in the reels feed —
 * that exclusion is structural, not a filter that could regress.
 *
 * This module is pure and unit-tested; the file plumbing lives in
 * services/mediaVault.ts.
 */

export type VaultKind = 'images';

/** Directory name per kind. A Record keyed by VaultKind: adding a kind to the
 *  type fails to compile until it is listed here, and the key-safety probe
 *  walks VAULT_KINDS, so it can never miss a new vault folder. */
const VAULT_DIR_BY_KIND: Record<VaultKind, string> = {
  images: 'myreels-vault-images',
};

export const VAULT_KINDS = Object.keys(VAULT_DIR_BY_KIND) as VaultKind[];

/** Directory names under the app sandbox (Paths.document). Deliberately NOT
 * part of PrivateArea in privateStore.ts: the v3.3 orphan sweep iterates the
 * video areas only, and these vaults keep no DB rows by design. */
export function vaultDirName(kind: VaultKind): string {
  return VAULT_DIR_BY_KIND[kind];
}

/** Validates the /vault/[kind] route parameter (unknown -> null). */
export function vaultKindFromParam(param: string | undefined | null): VaultKind | null {
  return param === 'images' ? param : null;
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

/** Lowercased extension without the dot ('' when none). */
export function fileExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : '';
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
