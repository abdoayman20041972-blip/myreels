import type { SQLiteDatabase } from 'expo-sqlite';
import type { TrashItem } from '../domain/trash';

function map(row: unknown): TrashItem {
  const r = row as Record<string, unknown>;
  return {
    video_id: String(r.video_id),
    trash_uri: String(r.trash_uri),
    filename: String(r.filename),
    original_storage: r.original_storage === 'private' ? 'private' : 'gallery',
    original_uri: String(r.original_uri),
    size_bytes: r.size_bytes == null ? null : Number(r.size_bytes),
    deleted_at: Number(r.deleted_at),
  };
}

export async function getTrashItems(db: SQLiteDatabase): Promise<TrashItem[]> {
  const rows = await db.getAllAsync(`SELECT * FROM trash_items ORDER BY deleted_at DESC`);
  return rows.map(map);
}

export async function insertTrashItem(db: SQLiteDatabase, item: TrashItem): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO trash_items
       (video_id, trash_uri, filename, original_storage, original_uri, size_bytes, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      item.video_id,
      item.trash_uri,
      item.filename,
      item.original_storage,
      item.original_uri,
      item.size_bytes,
      item.deleted_at,
    ],
  );
}

export async function removeTrashItem(db: SQLiteDatabase, videoId: string): Promise<void> {
  await db.runAsync(`DELETE FROM trash_items WHERE video_id = ?`, [videoId]);
}
