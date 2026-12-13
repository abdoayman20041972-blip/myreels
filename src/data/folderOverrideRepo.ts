import { getSetting, setSetting } from '@/data/settingsRepo';
import { openDatabase } from '@/data/db';
import { parseFolderNames, parseFolderOrder } from '@/domain/folderOverrides';

/**
 * 8.2.0 — the user's names and order for the DEVICE folders, in the settings
 * table (key/value) exactly like the 8.0.4 user-folder order. The `folders`
 * table itself is never written: the sync owns it and re-derives every
 * display_name on each scan (`foldersRepo.upsertFolders` overwrites it), so
 * an override stored there would be wiped by the next scan.
 *
 * ONE key for both sessions on purpose: the device folders are the phone's
 * own albums and both sessions see the same list, so a decoy split (like
 * user_folder_order_decoy) would only give one shared list two orders.
 */
export const FOLDER_NAMES_KEY = 'folder_names';
export const FOLDER_ORDER_KEY = 'folder_order';

export async function loadFolderNames(): Promise<Record<string, string>> {
  const db = await openDatabase();
  return parseFolderNames(await getSetting(db, FOLDER_NAMES_KEY));
}

export async function saveFolderName(folderId: string, name: string): Promise<void> {
  const db = await openDatabase();
  const names = parseFolderNames(await getSetting(db, FOLDER_NAMES_KEY));
  names[folderId] = name;
  await setSetting(db, FOLDER_NAMES_KEY, JSON.stringify(names));
}

export async function loadFolderOrder(): Promise<string[]> {
  const db = await openDatabase();
  return parseFolderOrder(await getSetting(db, FOLDER_ORDER_KEY));
}

export async function saveFolderOrder(ids: readonly string[]): Promise<void> {
  const db = await openDatabase();
  await setSetting(db, FOLDER_ORDER_KEY, JSON.stringify(ids));
}
