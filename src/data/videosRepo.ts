import type { SQLiteDatabase } from 'expo-sqlite';
import type { VideoRow, VideoScanInput } from './types';

/**
 * Videos repo. Video rows are NEVER hard-deleted (likes, comments, watch state survive);
 * vanished files get is_missing=1 and are hidden (plan 4).
 */

function mapVideoRow(row: unknown): VideoRow {
  const r = row as Record<string, unknown>;
  return {
    id: String(r.id),
    uri: String(r.uri),
    filename: String(r.filename),
    folder_id: String(r.folder_id),
    duration_ms: Number(r.duration_ms),
    width: r.width == null ? null : Number(r.width),
    height: r.height == null ? null : Number(r.height),
    file_created_at: Number(r.file_created_at),
    file_modified_at: r.file_modified_at == null ? null : Number(r.file_modified_at),
    added_to_library_at: Number(r.added_to_library_at),
    is_missing: Number(r.is_missing) === 1 ? 1 : 0,
    is_hidden: Number(r.is_hidden) === 1 ? 1 : 0,
    watched_ms: Number(r.watched_ms),
    is_seen: Number(r.is_seen) === 1 ? 1 : 0,
    seen_at: r.seen_at == null ? null : Number(r.seen_at),
    liked: Number(r.liked) === 1 ? 1 : 0,
    liked_at: r.liked_at == null ? null : Number(r.liked_at),
    playback_rate: Number(r.playback_rate),
    playback_rate_custom: Number(r.playback_rate_custom) === 1 ? 1 : 0,
    category: r.category == null ? null : String(r.category),
  };
}

export async function getAllVideos(db: SQLiteDatabase): Promise<VideoRow[]> {
  const rows = await db.getAllAsync<unknown>('SELECT * FROM videos');
  return rows.map(mapVideoRow);
}

export async function getVideoById(db: SQLiteDatabase, id: string): Promise<VideoRow | null> {
  const row = await db.getFirstAsync<unknown>('SELECT * FROM videos WHERE id = ?', [id]);
  return row ? mapVideoRow(row) : null;
}

export type SyncPayload = {
  inserts: VideoScanInput[];
  updates: VideoScanInput[];
  missingIds: string[];
};

/** Applies a full sync diff in one transaction. */
export async function applySync(db: SQLiteDatabase, payload: SyncPayload): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const v of payload.inserts) {
      await db.runAsync(
        `INSERT INTO videos
          (id, uri, filename, folder_id, duration_ms, width, height,
           file_created_at, file_modified_at, added_to_library_at, is_missing)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
         ON CONFLICT(id) DO NOTHING`,
        [
          v.id,
          v.uri,
          v.filename,
          v.folder_id,
          v.duration_ms,
          v.width,
          v.height,
          v.file_created_at,
          v.file_modified_at,
          Date.now(),
        ],
      );
    }
    for (const v of payload.updates) {
      await db.runAsync(
        `UPDATE videos SET
           uri = ?, folder_id = ?, duration_ms = ?, width = ?, height = ?, file_modified_at = ?,
           is_missing = 0
         WHERE id = ?`,
        [v.uri, v.folder_id, v.duration_ms, v.width, v.height, v.file_modified_at, v.id],
      );
    }
    for (const id of payload.missingIds) {
      await db.runAsync(`UPDATE videos SET is_missing = 1 WHERE id = ?`, [id]);
    }
  });
}

/**
 * Moves an old row's data (likes, comments, watch state) to a new asset id in one
 * transaction (plan 5.2 relink).
 *
 * FK-safe order (proven against real SQLite with PRAGMA foreign_keys=ON):
 *   1. INSERT the new row, copying liked/watch/seen/playback state from the old row
 *      (an in-place `UPDATE videos SET id = ...` fails with FOREIGN KEY constraint
 *      failed whenever the old row has comments, because comments.video_id still
 *      references the old id at statement end).
 *   2. Re-point the comments to the new id (parent row now exists).
 *   3. DELETE the old row (its comments were already moved, so the ON DELETE
 *      CASCADE has nothing left to remove).
 */
export async function relinkMove(
  db: SQLiteDatabase,
  oldId: string,
  scan: VideoScanInput,
): Promise<void> {
  await db.withTransactionAsync(async () => {
    const old = await getVideoById(db, oldId);
    if (!old) {
      return;
    }
    await db.runAsync(
      `INSERT INTO videos
         (id, uri, filename, folder_id, duration_ms, width, height,
          file_created_at, file_modified_at, added_to_library_at, is_missing,
          watched_ms, is_seen, seen_at, liked, liked_at, playback_rate,
          playback_rate_custom, is_hidden, category)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0,
              watched_ms, is_seen, seen_at, liked, liked_at, playback_rate,
              playback_rate_custom, is_hidden, category
       FROM videos WHERE id = ?`,
      [
        scan.id,
        scan.uri,
        old.filename,
        scan.folder_id,
        scan.duration_ms,
        scan.width,
        scan.height,
        old.file_created_at,
        scan.file_modified_at,
        old.added_to_library_at,
        oldId,
      ],
    );
    await db.runAsync(`UPDATE comments SET video_id = ? WHERE video_id = ?`, [
      scan.id,
      oldId,
    ]);
    await db.runAsync(`DELETE FROM videos WHERE id = ?`, [oldId]);
  });
}

/** Persists watch progress; marks seen exactly once when threshold is crossed. */
export async function setWatchProgress(
  db: SQLiteDatabase,
  id: string,
  watchedMs: number,
  isSeen: boolean,
): Promise<void> {
  await db.runAsync(
    `UPDATE videos SET watched_ms = ?, is_seen = ?, seen_at = CASE WHEN ? THEN COALESCE(seen_at, ?) ELSE seen_at END WHERE id = ?`,
    [watchedMs, isSeen ? 1 : 0, isSeen ? 1 : 0, Date.now(), id],
  );
}

/** Manual override: back to unseen (plan 5.4). */
export async function markUnseen(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync(
    `UPDATE videos SET is_seen = 0, watched_ms = 0, seen_at = NULL WHERE id = ?`,
    [id],
  );
}

export async function setLiked(
  db: SQLiteDatabase,
  id: string,
  liked: boolean,
  likedAt: number | null,
): Promise<void> {
  await db.runAsync(`UPDATE videos SET liked = ?, liked_at = ? WHERE id = ?`, [
    liked ? 1 : 0,
    likedAt,
    id,
  ]);
}

/** v2.1: moves a video to/from the hidden folder (flag, not a folder move). */
export async function setHidden(
  db: SQLiteDatabase,
  id: string,
  hidden: boolean,
): Promise<void> {
  await db.runAsync(`UPDATE videos SET is_hidden = ? WHERE id = ?`, [hidden ? 1 : 0, id]);
}

export async function setPlaybackRate(
  db: SQLiteDatabase,
  id: string,
  rate: number,
): Promise<void> {
  // playback_rate_custom = 1: an explicit per-video choice — from now on this
  // video uses its own rate even if the global default speed changes.
  await db.runAsync(
    `UPDATE videos SET playback_rate = ?, playback_rate_custom = 1 WHERE id = ?`,
    [rate, id],
  );
}

/** v2.2: the file was deleted from the DEVICE (manual delete or the daily
 *  cleanup) — soft-miss the row so likes/comments/watch state survive. */
export async function markMissing(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync(`UPDATE videos SET is_missing = 1 WHERE id = ?`, [id]);
}

/** Global reset: everything unseen; likes and comments untouched (plan 5.4). */
export async function resetWatchHistory(db: SQLiteDatabase): Promise<void> {
  await db.runAsync(`UPDATE videos SET watched_ms = 0, is_seen = 0, seen_at = NULL`);
}

export { mapVideoRow };
