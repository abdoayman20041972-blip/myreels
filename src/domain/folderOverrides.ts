/**
 * 8.2.0 — the user's NAME and ORDER for the device folders (the gallery
 * albums the app builds from MediaStore).
 *
 * Both are DISPLAY-ONLY: a folder's identity is its album id (the `folders`
 * row id, which every video carries as `folder_id`), so renaming a folder or
 * moving it never re-routes a video. The album TITLE keeps driving only the
 * default label the sync writes (`mapAlbumTitleToDisplayName`), which is why
 * renaming «إنستجرام» to anything keeps new Instagram videos landing in that
 * same card.
 *
 * PURE logic — no React/Expo imports, unit-tested like the rest of domain/.
 */

/** Longest name the rename sheet accepts (matches the user-folder cap). */
export const FOLDER_NAME_MAX = 40;

/** Trim, collapse inner whitespace, drop control characters, cap the length. */
export function sanitizeFolderName(raw: string): string {
  const clean = (raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.slice(0, FOLDER_NAME_MAX).trim();
}

/** A JSON object of folderId -> name; anything malformed is dropped, never thrown. */
export function parseFolderNames(raw: string | null): Record<string, string> {
  if (!raw) {
    return {};
  }
  try {
    const obj = JSON.parse(raw) as unknown;
    if (obj == null || typeof obj !== 'object' || Array.isArray(obj)) {
      return {};
    }
    const out: Record<string, string> = {};
    for (const [id, value] of Object.entries(obj as Record<string, unknown>)) {
      if (id === '' || typeof value !== 'string') {
        continue;
      }
      const name = sanitizeFolderName(value);
      if (name !== '') {
        out[id] = name;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** A JSON array of folder ids in display order; duplicates and junk dropped. */
export function parseFolderOrder(raw: string | null): string[] {
  if (!raw) {
    return [];
  }
  try {
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) {
      return [];
    }
    const out: string[] = [];
    const seen = new Set<string>();
    for (const value of arr) {
      if (typeof value !== 'string' || value === '' || seen.has(value)) {
        continue;
      }
      seen.add(value);
      out.push(value);
    }
    return out;
  } catch {
    return [];
  }
}

/** The name to SHOW: the user's name when set, the sync's display name otherwise. */
export function folderDisplayName(
  folderId: string,
  fallback: string,
  names: Readonly<Record<string, string>>,
): string {
  const custom = names[folderId];
  return custom != null && custom !== '' ? custom : fallback;
}

/**
 * Applies the saved order: ids listed in `order` come first in that exact
 * order; every other folder follows in the order it was given (the caller's
 * own default sort). Ids in `order` that no longer exist are skipped, so a
 * removed album can never leave a hole or push a live folder out.
 */
export function orderFolders<T extends { id: string }>(
  folders: readonly T[],
  order: readonly string[],
): T[] {
  if (order.length === 0 || folders.length === 0) {
    return [...folders];
  }
  const byId = new Map(folders.map((f) => [f.id, f]));
  const placed = new Set<string>();
  const out: T[] = [];
  for (const id of order) {
    const folder = byId.get(id);
    if (folder && !placed.has(id)) {
      placed.add(id);
      out.push(folder);
    }
  }
  for (const folder of folders) {
    if (!placed.has(folder.id)) {
      out.push(folder);
    }
  }
  return out;
}

/**
 * Drops names/order entries whose folder is gone (the album id changed or the
 * album was removed). Keeps the stored JSON from growing forever.
 */
export function pruneFolderOverrides(
  names: Readonly<Record<string, string>>,
  order: readonly string[],
  liveIds: ReadonlySet<string>,
): { names: Record<string, string>; order: string[] } {
  const keptNames: Record<string, string> = {};
  for (const [id, name] of Object.entries(names)) {
    if (liveIds.has(id)) {
      keptNames[id] = name;
    }
  }
  return { names: keptNames, order: order.filter((id) => liveIds.has(id)) };
}

/** Moves one id one step inside `order`; null at an edge or when absent. */
export function moveFolderId(
  order: readonly string[],
  folderId: string,
  direction: 'up' | 'down',
): string[] | null {
  const index = order.indexOf(folderId);
  if (index < 0) {
    return null;
  }
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= order.length) {
    return null;
  }
  const next = [...order];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}

/**
 * 8.2.0 — moves one entry of an ordered id list to a new index (drag and drop
 * on the folders grid). Returns null when nothing would change: same index,
 * an out-of-range index, or an id that is not in the list. Pure, so the drop
 * math is unit-tested without any gesture.
 */
export function reorderIds(
  ids: readonly string[],
  from: number,
  to: number,
): string[] | null {
  if (from === to || from < 0 || to < 0 || from >= ids.length || to >= ids.length) {
    return null;
  }
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  if (moved == null) {
    return null;
  }
  next.splice(to, 0, moved);
  return next;
}
