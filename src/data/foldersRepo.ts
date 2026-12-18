import type { SQLiteDatabase } from 'expo-sqlite';
import type { FolderRow } from './types';

/**
 * Folders repo. Folder rows mirror gallery albums + the 'unsorted' pseudo folder.
 */
export type FolderInput = {
  id: string;
  album_title: string;
  display_name: string;
  created_at: number;
};

export async function upsertFolders(db: SQLiteDatabase, folders: FolderInput[]): Promise<void> {
  if (folders.length === 0) {
    return;
  }
  await db.withTransactionAsync(async () => {
    for (const f of folders) {
      await db.runAsync(
        `INSERT INTO folders (id, album_title, display_name, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET album_title = excluded.album_title,
           display_name = excluded.display_name`,
        [f.id, f.album_title, f.display_name, f.created_at],
      );
    }
  });
}

export async function getAllFolders(db: SQLiteDatabase): Promise<FolderRow[]> {
  const rows = await db.getAllAsync<unknown>('SELECT * FROM folders');
  return rows.map((row) => {
    const r = row as Record<string, unknown>;
    return {
      id: String(r.id),
      album_title: String(r.album_title),
      display_name: String(r.display_name),
      created_at: Number(r.created_at),
    };
  });
}

/**
 * 8.3.5 — how many video ROWS (visible, hidden, private, missing alike) each
 * folder owns. The order screen uses it to tell a folder that is genuinely
 * empty from one that only holds hidden/private videos: only the first may be
 * deleted, and `PRAGMA foreign_keys=ON` would refuse the second anyway.
 */
export async function countVideoRowsPerFolder(
  db: SQLiteDatabase,
): Promise<Record<string, number>> {
  const rows = await db.getAllAsync<{ folder_id: string; n: number }>(
    'SELECT folder_id, COUNT(*) AS n FROM videos GROUP BY folder_id',
  );
  const out: Record<string, number> = {};
  for (const row of rows) {
    out[String(row.folder_id)] = Number(row.n) || 0;
  }
  return out;
}

/**
 * 8.3.5 — deletes ONE folder row that owns no video at all. The guard is in the
 * statement itself: a folder with any video row is never removed (and the
 * foreign key would refuse it). `unsorted` is the app's own pseudo folder and
 * is never deleted. No file is touched anywhere by this.
 *
 * The sync creates folder rows only from albums that have a collected video
 * (services/mediaSync), so a deleted album comes back by itself the moment a
 * video exists in it again.
 */
export async function deleteEmptyFolder(db: SQLiteDatabase, id: string): Promise<boolean> {
  if (!id || id === 'unsorted') {
    return false;
  }
  const result = await db.runAsync(
    `DELETE FROM folders
      WHERE id = ?
        AND id <> 'unsorted'
        AND NOT EXISTS (SELECT 1 FROM videos WHERE folder_id = ?)`,
    [id, id],
  );
  return (result.changes ?? 0) > 0;
}
