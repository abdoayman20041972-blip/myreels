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

export async function getFolderById(db: SQLiteDatabase, id: string): Promise<FolderRow | null> {
  const row = await db.getFirstAsync<unknown>('SELECT * FROM folders WHERE id = ?', [id]);
  if (!row) {
    return null;
  }
  const r = row as Record<string, unknown>;
  return {
    id: String(r.id),
    album_title: String(r.album_title),
    display_name: String(r.display_name),
    created_at: Number(r.created_at),
  };
}
