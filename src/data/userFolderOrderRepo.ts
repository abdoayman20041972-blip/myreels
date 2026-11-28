import { getSetting, setSetting } from './settingsRepo';
import { openDatabase } from './db';
import { parseUserFolderOrder } from '../domain/userFolders';

/**
 * 8.0.4 — the user's folder order, in the settings table (key/value). Two keys
 * so a decoy session never reads or writes the real order and the other way
 * round. Never touches user_folders / user_folder_items.
 */
export const USER_FOLDER_ORDER_KEY = 'user_folder_order';
export const USER_FOLDER_ORDER_DECOY_KEY = 'user_folder_order_decoy';

export async function loadUserFolderOrders(): Promise<{ real: string[]; decoy: string[] }> {
  const db = await openDatabase();
  return {
    real: parseUserFolderOrder(await getSetting(db, USER_FOLDER_ORDER_KEY)),
    decoy: parseUserFolderOrder(await getSetting(db, USER_FOLDER_ORDER_DECOY_KEY)),
  };
}

export async function saveUserFolderOrder(decoy: boolean, ids: readonly string[]): Promise<void> {
  const db = await openDatabase();
  await setSetting(
    db,
    decoy ? USER_FOLDER_ORDER_DECOY_KEY : USER_FOLDER_ORDER_KEY,
    JSON.stringify(ids),
  );
}
