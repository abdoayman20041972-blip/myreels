import { getSetting, setSetting } from '@/data/settingsRepo';
import { openDatabase } from '@/data/db';
import { parseFolderSortMode, type FolderSortMode } from '@/domain/advancedSort';

const KEY = 'folder_sorts';
/** 8.2.0 — the per-folder MANUAL order lives under its own key, so switching
 *  the sort away from 'manual' keeps his order instead of deleting it. */
const ORDER_KEY = 'folder_manual_orders';

/** Parse the stored JSON map; bad data gives an empty map (never throws). */
function parseFolderSorts(raw: string | null): Record<string, FolderSortMode> {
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

/** Parse the stored order map; bad data gives an empty map (never throws). */
function parseManualOrders(raw: string | null): Record<string, string[]> {
  if (!raw) {
    return {};
  }
  try {
    const obj = JSON.parse(raw) as unknown;
    if (obj == null || typeof obj !== 'object' || Array.isArray(obj)) {
      return {};
    }
    const out: Record<string, string[]> = {};
    for (const [folderId, value] of Object.entries(obj as Record<string, unknown>)) {
      if (Array.isArray(value)) {
        out[folderId] = value.filter((id): id is string => typeof id === 'string');
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** The saved manual order of one folder (video ids, first = top). */
export async function loadFolderManualOrder(folderId: string): Promise<string[]> {
  const db = await openDatabase();
  return parseManualOrders(await getSetting(db, ORDER_KEY))[folderId] ?? [];
}

/** Saves the manual order of one folder. The sort mode itself is untouched. */
export async function saveFolderManualOrder(
  folderId: string,
  order: readonly string[],
): Promise<void> {
  const db = await openDatabase();
  const all = parseManualOrders(await getSetting(db, ORDER_KEY));
  all[folderId] = [...order];
  await setSetting(db, ORDER_KEY, JSON.stringify(all));
}
