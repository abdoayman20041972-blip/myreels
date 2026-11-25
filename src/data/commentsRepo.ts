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
    position_ms: r.position_ms == null ? null : Number(r.position_ms),
  };
}

export async function listForVideo(db: SQLiteDatabase, videoId: string): Promise<CommentRow[]> {
  const rows = await db.getAllAsync<unknown>(
    'SELECT * FROM comments WHERE video_id = ? ORDER BY (position_ms IS NULL) ASC, position_ms ASC, created_at ASC, id ASC',
    [videoId],
  );
  return rows.map(mapCommentRow);
}

export async function addComment(
  db: SQLiteDatabase,
  videoId: string,
  body: string,
  positionMs: number | null = null,
): Promise<CommentRow> {
  const now = Date.now();
  const pos = positionMs != null && Number.isFinite(positionMs) && positionMs >= 0 ? Math.round(positionMs) : null;
  const res = await db.runAsync(
    'INSERT INTO comments (video_id, body, created_at, updated_at, position_ms) VALUES (?, ?, ?, ?, ?)',
    [videoId, body, now, now, pos],
  );
  return {
    id: Number(res.lastInsertRowId),
    video_id: videoId,
    body,
    created_at: now,
    updated_at: now,
    position_ms: pos,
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

/** v2.2 — one comment joined with its video row (comments history screen). */
export type CommentWithVideo = CommentRow & {
  video_filename: string;
  folder_id: string;
  is_hidden: 0 | 1;
  is_missing: 0 | 1;
};

/** ALL comments, newest first, with the video they were written on. */
export async function listAllWithVideo(db: SQLiteDatabase): Promise<CommentWithVideo[]> {
  const rows = await db.getAllAsync<unknown>(
    `SELECT c.id, c.video_id, c.body, c.created_at, c.updated_at, c.position_ms,
            v.filename AS video_filename, v.folder_id AS folder_id,
            v.is_hidden AS is_hidden, v.is_missing AS is_missing
     FROM comments c JOIN videos v ON v.id = c.video_id
     ORDER BY c.created_at DESC, c.id DESC`,
  );
  return rows.map((row) => {
    const r = row as Record<string, unknown>;
    return {
      id: Number(r.id),
      video_id: String(r.video_id),
      body: String(r.body),
      created_at: Number(r.created_at),
      updated_at: Number(r.updated_at),
      position_ms: r.position_ms == null ? null : Number(r.position_ms),
      video_filename: String(r.video_filename),
      folder_id: String(r.folder_id),
      is_hidden: Number(r.is_hidden) === 1 ? 1 : 0,
      is_missing: Number(r.is_missing) === 1 ? 1 : 0,
    };
  });
}
