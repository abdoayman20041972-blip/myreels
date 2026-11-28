/**
 * v6.5 — USER-CREATED FOLDERS («مجلداتي») — PURE logic.
 *
 * A user folder is a PLAYLIST: a name + a chosen icon + an ordered list of
 * video ids. It never moves files or rewrites folder_id — a video can sit in
 * any number of user folders while staying in its real device folder.
 *
 * Everything here is pure so the unit tests pin the rules the repo and the
 * UI rely on: which icons are legal, how ids are minted, how names are
 * sanitized, how membership positions are appended, and how the store
 * filters stale ids out of a folder's video list.
 */

import type { IconName } from './uiTypes';

/** The icon choices the create/edit folder sheet offers (Ionicons ids). */
export const USER_FOLDER_ICONS = [
  'folder',
  'heart',
  'star',
  'flame',
  'videocam',
  'film',
  'musical-notes',
  'game-controller',
  'football',
  'basketball',
  'airplane',
  'car',
  'tv',
  'restaurant',
  'rocket',
  'sparkles',
] as const satisfies readonly IconName[];

export type UserFolderIcon = (typeof USER_FOLDER_ICONS)[number];

export function isUserFolderIcon(value: string | null | undefined): value is UserFolderIcon {
  return value != null && (USER_FOLDER_ICONS as readonly string[]).includes(value);
}

/** Parses a stored icon row; unknown/missing → 'folder'. */
export function parseUserFolderIcon(raw: string | null): UserFolderIcon {
  return isUserFolderIcon(raw) ? raw : 'folder';
}

/** The default icon for new folders (also the fallback for bad rows). */
export const DEFAULT_USER_FOLDER_ICON: UserFolderIcon = 'folder';

/** Max folder name length (dp of the UI, not a DB constraint). */
export const USER_FOLDER_NAME_MAX = 40;

/**
 * Trims, collapses internal whitespace and caps a folder name. An empty
 * result means "not submittable" (the sheet keeps its button disabled).
 */
export function sanitizeUserFolderName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, USER_FOLDER_NAME_MAX);
}

/** Id prefix of a folder created INSIDE a decoy session. Real folders are
 *  `uf_...`; the prefix is the whole session tag (no schema change). */
export const DECOY_FOLDER_PREFIX = 'ufd_';

/** Was this folder created in a decoy session? */
export function isDecoyFolderId(id: string): boolean {
  return id.startsWith(DECOY_FOLDER_PREFIX);
}

/** Folders a session may see: a real session sees only real folders, a decoy
 *  session only the folders it created itself. */
export function visibleUserFolders<T extends { id: string }>(
  folders: readonly T[],
  decoyActive: boolean,
): T[] {
  return folders.filter((f) => isDecoyFolderId(f.id) === decoyActive);
}

/** Mints a collision-safe id (ms timestamp + a random tail). */
export function newUserFolderId(decoy = false): string {
  const rand = Math.floor(Math.random() * 0x10000)
    .toString(16)
    .padStart(4, '0');
  return `${decoy ? DECOY_FOLDER_PREFIX : 'uf_'}${Date.now().toString(36)}_${rand}`;
}

/**
 * The next `position` for a batch of new member ids, given the current max.
 * PURE — the repo supplies the current max from the DB.
 */
export function nextPosition(currentMax: number, offsetInBatch: number): number {
  return currentMax + 1 + offsetInBatch;
}

/**
 * Drops ids that no longer resolve to a USABLE library video. The same rule
 * the feeds apply: missing files are gone, hidden files live in the hidden
 * world only. Keeps the folder's own order. PURE.
 */
export function usableFolderVideoIds(
  videoIds: readonly string[],
  videos: ReadonlyMap<string, { is_missing: number; is_hidden: number }>,
): string[] {
  const out: string[] = [];
  for (const id of videoIds) {
    const v = videos.get(id);
    if (!v || v.is_missing === 1 || v.is_hidden === 1) {
      continue;
    }
    out.push(id);
  }
  return out;
}

/** True when the video can be ADDED to a user folder (usable, per above). */
export function canAddToUserFolder(
  video: { is_missing: number; is_hidden: number } | undefined,
): boolean {
  return video != null && video.is_missing === 0 && video.is_hidden === 0;
}

/**
 * 8.0.4 — the user's own folder ORDER. Stored as an id list in the settings
 * table (no schema change): `saved` is the display order the user chose.
 * Folders NOT in `saved` (created after the last reorder, or never reordered)
 * come FIRST in the order given (newest first, as the repo returns them);
 * saved folders follow in the saved order; saved ids that no longer exist
 * are ignored. PURE, never drops or duplicates a folder.
 */
export function orderUserFolders<T extends { id: string }>(
  folders: readonly T[],
  saved: readonly string[],
): T[] {
  const rank = new Map<string, number>();
  saved.forEach((id, i) => {
    if (!rank.has(id)) {
      rank.set(id, i);
    }
  });
  const fresh = folders.filter((f) => !rank.has(f.id));
  const known = folders
    .filter((f) => rank.has(f.id))
    .sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  return [...fresh, ...known];
}

/** Parses the stored order; anything but a JSON array of strings gives []. */
export function parseUserFolderOrder(raw: string | null): string[] {
  if (!raw) {
    return [];
  }
  try {
    const value = JSON.parse(raw) as unknown;
    if (!Array.isArray(value)) {
      return [];
    }
    const out: string[] = [];
    for (const item of value) {
      if (typeof item === 'string' && item.length > 0 && !out.includes(item)) {
        out.push(item);
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** The ids after moving `id` one step; null at the edge or for an unknown id. */
export function moveFolderId(
  ids: readonly string[],
  id: string,
  direction: 'up' | 'down',
): string[] | null {
  const from = ids.indexOf(id);
  const to = direction === 'up' ? from - 1 : from + 1;
  if (from < 0 || to < 0 || to >= ids.length) {
    return null;
  }
  const next = [...ids];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** A folder (other than `exceptId`) already carries this name (compared sanitized, case-insensitive). */
export function isUserFolderNameTaken(
  name: string,
  folders: readonly { id: string; name: string }[],
  exceptId?: string,
): boolean {
  const wanted = sanitizeUserFolderName(name).toLowerCase();
  return folders.some((f) => f.id !== exceptId && sanitizeUserFolderName(f.name).toLowerCase() === wanted);
}
