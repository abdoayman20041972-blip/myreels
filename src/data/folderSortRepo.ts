import { getSetting, setSetting } from '@/data/settingsRepo';
import { openDatabase } from '@/data/db';
import { parseFolderSortMode, type FolderSortMode } from '@/domain/advancedSort';

const KEY = 'folder_sorts';

/** Parse the stored JSON map; bad data gives an empty map (never throws). */
export function parseFolderSorts(raw: string | null): Record<string, FolderSortMode> {
  if (!raw) {
    return {};
  }
  try {
    const obj = JSON.parse(raw) as unknown;
    if (obj == null || typeof obj !== 'object' || Array.isArray(obj)) {
      return {};
    }
    const out: Record<string, FolderSortMode> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      out[k] = parseFolderSortMode(v);
    }
    return out;
  } catch {
    return {};
  }
}

export async function loadFolderSort(folderId: string): Promise<FolderSortMode> {
  const db = await openDatabase();
  return parseFolderSorts(await getSetting(db, KEY))[folderId] ?? 'newest';
}

export async function saveFolderSort(folderId: string, mode: FolderSortMode): Promise<void> {
  const db = await openDatabase();
  const all = parseFolderSorts(await getSetting(db, KEY));
  all[folderId] = mode;
  await setSetting(db, KEY, JSON.stringify(all));
}
