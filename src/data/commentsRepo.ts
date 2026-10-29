import type { SQLiteDatabase } from 'expo-sqlite';
import type { CommentRow } from './types';

/**
 * Plain-text notes attached to a video (plan 5.7). Oldest first.
 */

function mapCommentRow(row: unknown): CommentRow {
  const r = row as Record<string, unknown>;
  return {
    id: Number(r.id),
    video_id: String(r.video_id),
    body: String(r.body),
    created_at: Number(r.created_at),
    updated_at: Number(r.updated_at),
  };
}

export async function listForVideo(db: SQLiteDatabase, videoId: string): Promise<CommentRow[]> {
  const rows = await db.getAllAsync<unknown>(
    'SELECT * FROM comments WHERE video_id = ? ORDER BY created_at ASC, id ASC',
    [videoId],
  );
  return rows.map(mapCommentRow);
}

export async function addComment(
  db: SQLiteDatabase,
  videoId: string,
  body: string,
): Promise<CommentRow> {
  const now = Date.now();
  const res = await db.runAsync(
    'INSERT INTO comments (video_id, body, created_at, updated_at) VALUES (?, ?, ?, ?)',
    [videoId, body, now, now],
  );
  return {
    id: Number(res.lastInsertRowId),
    video_id: videoId,
    body,
    created_at: now,
    updated_at: now,
  };
}

export async function updateComment(
  db: SQLiteDatabase,
  id: number,
  body: string,
): Promise<void> {
  await db.runAsync('UPDATE comments SET body = ?, updated_at = ? WHERE id = ?', [
    body,
    Date.now(),
    id,
  ]);
}

export async function deleteComment(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM comments WHERE id = ?', [id]);
}

/** Counts per video id for badges (loaded once at hydration). */
export async function countsByVideo(db: SQLiteDatabase): Promise<Record<string, number>> {
  const rows = await db.getAllAsync<{ video_id: string; c: number }>(
    'SELECT video_id, COUNT(*) AS c FROM comments GROUP BY video_id',
  );
  const out: Record<string, number> = {};
  for (const row of rows) {
    out[String(row.video_id)] = Number(row.c);
  }
  return out;
}
