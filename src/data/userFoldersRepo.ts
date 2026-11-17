import type { SQLiteDatabase } from 'expo-sqlite';
import type { UserFolderItemRow, UserFolderRow } from './types';

/**
 * v6.5 — USER-CREATED FOLDERS repo (DB v7 tables).
 *
 * Write-through from the library store; every mutation is small and
 * transactional. Positions are 1-based and append-ordered (add order), and
 * removals keep gaps on purpose — position only needs to ORDER, not to be
 * contiguous.
 */

function rowToFolder(row: Record<string, unknown>): UserFolderRow {
  return {
    id: String(row.id),
    name: String(row.name),
    icon: String(row.icon),
    created_at: Number(row.created_at),
  };
}

function rowToItem(row: Record<string, unknown>): UserFolderItemRow {
  return {
    folder_id: String(row.folder_id),
    video_id: String(row.video_id),
    position: Number(row.position),
    added_at: Number(row.added_at),
  };
}

export async function getAllUserFolders(db: SQLiteDatabase): Promise<UserFolderRow[]> {
  const rows = await db.getAllAsync<unknown>(
    'SELECT * FROM user_folders ORDER BY created_at DESC',
  );
  return rows.map((row) => rowToFolder(row as Record<string, unknown>));
}

/** The ordered membership ids of one folder (position ASC). */
export async function getUserFolderVideoIds(
  db: SQLiteDatabase,
  folderId: string,
): Promise<string[]> {
  const rows = await db.getAllAsync<unknown>(
    'SELECT video_id FROM user_folder_items WHERE folder_id = ? ORDER BY position ASC, added_at ASC',
    [folderId],
  );
  return rows.map((row) => String((row as Record<string, unknown>).video_id));
}

/** All membership rows (one hydrated pass for the whole store). */
export async function getAllUserFolderItems(
  db: SQLiteDatabase,
): Promise<UserFolderItemRow[]> {
  const rows = await db.getAllAsync<unknown>(
    'SELECT * FROM user_folder_items ORDER BY folder_id, position ASC, added_at ASC',
  );
  return rows.map((row) => rowToItem(row as Record<string, unknown>));
}

/** Creates the folder row and its first members in ONE transaction. */
export async function createUserFolder(
  db: SQLiteDatabase,
  folder: UserFolderRow,
  videoIds: readonly string[],
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'INSERT INTO user_folders (id, name, icon, created_at) VALUES (?, ?, ?, ?)',
      [folder.id, folder.name, folder.icon, folder.created_at],
    );
    await insertItems(db, folder.id, videoIds, 0);
  });
}

async function insertItems(
  db: SQLiteDatabase,
  folderId: string,
  videoIds: readonly string[],
  startPosition: number,
): Promise<void> {
  const now = Date.now();
  for (let i = 0; i < videoIds.length; i += 1) {
    await db.runAsync(
      `INSERT INTO user_folder_items (folder_id, video_id, position, added_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(folder_id, video_id) DO NOTHING`,
      [folderId, videoIds[i], startPosition + i + 1, now],
    );
  }
}

/** Appends ids that are not members yet (dedup via the PK). */
export async function addUserFolderVideos(
  db: SQLiteDatabase,
  folderId: string,
  videoIds: readonly string[],
): Promise<void> {
  if (videoIds.length === 0) {
    return;
  }
  await db.withTransactionAsync(async () => {
    const row = await db.getFirstAsync<{ max: number | null }>(
      'SELECT MAX(position) AS max FROM user_folder_items WHERE folder_id = ?',
      [folderId],
    );
    const base = row?.max ?? 0;
    await insertItems(db, folderId, videoIds, base);
  });
}

export async function removeUserFolderVideos(
  db: SQLiteDatabase,
  folderId: string,
  videoIds: readonly string[],
): Promise<void> {
  if (videoIds.length === 0) {
    return;
  }
  await db.withTransactionAsync(async () => {
    for (const id of videoIds) {
      await db.runAsync(
        'DELETE FROM user_folder_items WHERE folder_id = ? AND video_id = ?',
        [folderId, id],
      );
    }
  });
}

export async function renameUserFolder(
  db: SQLiteDatabase,
  folderId: string,
  name: string,
): Promise<void> {
  await db.runAsync('UPDATE user_folders SET name = ? WHERE id = ?', [name, folderId]);
}

export async function setUserFolderIcon(
  db: SQLiteDatabase,
  folderId: string,
  icon: string,
): Promise<void> {
  await db.runAsync('UPDATE user_folders SET icon = ? WHERE id = ?', [icon, folderId]);
}

export async function deleteUserFolder(db: SQLiteDatabase, folderId: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM user_folder_items WHERE folder_id = ?', [folderId]);
    await db.runAsync('DELETE FROM user_folders WHERE id = ?', [folderId]);
  });
}
