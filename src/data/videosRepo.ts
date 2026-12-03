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
    storage: r.storage === 'private' ? 'private' : 'gallery',
    duration_ms: Number(r.duration_ms),
    width: r.width == null ? null : Number(r.width),
    height: r.height == null ? null : Number(r.height),
    file_created_at: Number(r.file_created_at),
    file_modified_at: r.file_modified_at == null ? null : Number(r.file_modified_at),
    added_to_library_at: Number(r.added_to_library_at),
    is_missing: Number(r.is_missing) === 1 ? 1 : 0,
    is_hidden: Number(r.is_hidden) === 1 ? 1 : 0,
    is_private: Number(r.is_private) === 1 ? 1 : 0,
    watched_ms: Number(r.watched_ms),
    is_seen: Number(r.is_seen) === 1 ? 1 : 0,
    seen_at: r.seen_at == null ? null : Number(r.seen_at),
    liked: Number(r.liked) === 1 ? 1 : 0,
    liked_at: r.liked_at == null ? null : Number(r.liked_at),
    playback_rate: Number(r.playback_rate),
    playback_rate_custom: Number(r.playback_rate_custom) === 1 ? 1 : 0,
    category: r.category == null ? null : String(r.category),
    custom_name: r.custom_name == null ? null : String(r.custom_name),
    size_bytes: r.size_bytes == null ? null : Number(r.size_bytes),
    is_encrypted: Number(r.is_encrypted) === 1 ? 1 : 0,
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

type SyncPayload = {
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
           file_created_at, file_modified_at, added_to_library_at, is_missing, storage)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'gallery')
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
      // Full-review fix 1 — the plan was diffed against GALLERY rows only,
      // but a hide/app-only move can flip a row to 'private' between the
      // diff and this transaction. Writing the gallery scan over such a row
      // would re-point it at the gallery file the move is about to delete,
      // losing the video from the app. The storage guard makes the write a
      // no-op in that race; the private row keeps pointing at its sandbox
      // copy (the next sync re-reads and publishes the true state anyway).
      await db.runAsync(
        `UPDATE videos SET
           uri = ?, folder_id = ?, duration_ms = ?, width = ?, height = ?,
           size_bytes = CASE WHEN file_modified_at IS ? THEN size_bytes ELSE NULL END,
           file_modified_at = ?,
           is_missing = 0
         WHERE id = ? AND storage = 'gallery'`,
        [v.uri, v.folder_id, v.duration_ms, v.width, v.height, v.file_modified_at, v.file_modified_at, v.id],
      );
    }
    for (const id of payload.missingIds) {
      // Same race as above: never flag a row that just became private — its
      // file lives in the sandbox, outside the MediaStore scan, and its real
      // missing state comes from the disk check in mediaSync.runSync.
      await db.runAsync(`UPDATE videos SET is_missing = 1 WHERE id = ? AND storage = 'gallery'`, [id]);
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
 *   3. G-02 (phase-5 audit) — re-point «مجلداتي» membership (user_folder_items)
 *      and watch_events to the new id too: the old code moved ONLY comments,
 *      so a video filed in a user folder silently vanished from «مجلداتي»
 *      the moment the gallery re-indexed the file under a new asset id
 *      (file moved/renamed on the device). UPDATE OR IGNORE keeps the row's
 *      position; the DELETE that follows drops rows the UPDATE could not
 *      move because the new id already sits in the SAME folder (PK
 *      conflict) — the membership survives under the new id either way.
 *   4. DELETE the old row (its comments were already moved, so the ON DELETE
 *      CASCADE has nothing left to remove).
 */
export async function relinkMove(
  db: SQLiteDatabase,
  oldId: string,
  scan: VideoScanInput,
): Promise<void> {
  await db.withTransactionAsync(async () => {
    const old = await getVideoById(db, oldId);
    // Full-review fix 1 — same race as applySync: the relink was planned
    // against a gallery row. If a move made it private meanwhile, relinking
    // would DELETE the private row (its sandbox file orphaned) and recreate
    // a gallery row for a file the move may be deleting. Skip instead; the
    // next sync re-plans from the true state.
    if (!old || old.storage !== 'gallery') {
      return;
    }
    await db.runAsync(
      `INSERT INTO videos
         (id, uri, filename, folder_id, duration_ms, width, height,
          file_created_at, file_modified_at, added_to_library_at, is_missing,
          watched_ms, is_seen, seen_at, liked, liked_at, playback_rate,
          playback_rate_custom, is_hidden, is_private, category, custom_name, size_bytes, storage)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0,
              watched_ms, is_seen, seen_at, liked, liked_at, playback_rate,
              playback_rate_custom, is_hidden, is_private, category, custom_name, size_bytes, 'gallery'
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
    await db.runAsync(`UPDATE OR IGNORE user_folder_items SET video_id = ? WHERE video_id = ?`, [
      scan.id,
      oldId,
    ]);
    await db.runAsync(`DELETE FROM user_folder_items WHERE video_id = ?`, [oldId]);
    await db.runAsync(`UPDATE watch_events SET video_id = ? WHERE video_id = ?`, [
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

/* ------------------------------------------------------------------ */
/* v2.4 — private storage (app sandbox: link downloads + hidden vault) */
/* ------------------------------------------------------------------ */

/** A gallery file became private (hidden into the vault or marked
 *  "خاص بالتطبيق"): repoint the row at the sandbox file. Id stays the same
 *  so likes/comments/watch state keep working. The row's folder_id is NEVER
 *  touched (v2.6: app-only videos stay in their folder).
 *  - hidden=true: vault semantics (is_hidden=1); the is_private mark is
 *    PRESERVED so un-hiding returns an app-only video to its app-only state.
 *  - appOnly=true: sets is_private=1 (the v2.6 mark). */
export async function convertToPrivate(
  db: SQLiteDatabase,
  id: string,
  v: { uri: string; filename: string; hidden: boolean; appOnly?: boolean },
): Promise<void> {
  await db.runAsync(
    `UPDATE videos SET storage = 'private', uri = ?, filename = ?, is_hidden = ?,
       is_private = CASE WHEN ? = 1 THEN 1 ELSE is_private END
     WHERE id = ?`,
    [v.uri, v.filename, v.hidden ? 1 : 0, v.appOnly === true ? 1 : 0, id],
  );
}

/** Rollback of convertToPrivate: the row is a gallery asset again.
 *  isHidden/folderId restore the row's PRE-MOVE state (a plain
 *  is_hidden=0 was wrong when rolling back a legacy hidden row); is_private
 *  always goes back to 0 — only gallery rows are ever rolled back here. */
export async function revertToGallery(
  db: SQLiteDatabase,
  id: string,
  v: { uri: string; filename: string; isHidden?: boolean; folderId?: string },
): Promise<void> {
  await db.runAsync(
    `UPDATE videos SET storage = 'gallery', uri = ?, filename = ?, is_hidden = ?, is_private = 0, is_encrypted = 0, folder_id = COALESCE(?, folder_id) WHERE id = ?`,
    [v.uri, v.filename, v.isHidden ? 1 : 0, v.folderId ?? null, id],
  );
}

/** A private file was exported back to the gallery: the new MediaStore asset
 *  has a NEW id, so this is a relink (comments move with the row; user state
 *  is copied; the row ends up as a normal gallery row). G-02 (phase-5 audit):
 *  user_folder_items + watch_events follow the new id exactly like in
 *  relinkMove — otherwise an app-only video returned to the library dropped
 *  out of every «مجلداتي» folder that held it. */
export async function relinkToGallery(
  db: SQLiteDatabase,
  oldId: string,
  scan: VideoScanInput,
): Promise<void> {
  await db.withTransactionAsync(async () => {
    const old = await getVideoById(db, oldId);
    if (!old) {
      return;
    }
    // A media sync that ran between the export and this relink may already
    // have inserted the fresh asset as its own (empty) row; the INSERT below
    // would then die on the primary key and leave a duplicate. That row holds
    // no user state yet (no comments/likes), so it is replaced.
    if (scan.id !== oldId) {
      await db.runAsync(`DELETE FROM videos WHERE id = ?`, [scan.id]);
    }
    await db.runAsync(
      `INSERT INTO videos
         (id, uri, filename, folder_id, duration_ms, width, height,
          file_created_at, file_modified_at, added_to_library_at, is_missing,
          watched_ms, is_seen, seen_at, liked, liked_at, playback_rate,
          playback_rate_custom, is_hidden, is_private, category, custom_name, storage)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0,
              watched_ms, is_seen, seen_at, liked, liked_at, playback_rate,
              playback_rate_custom, 0, 0, category, custom_name, 'gallery'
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
    await db.runAsync(`UPDATE OR IGNORE user_folder_items SET video_id = ? WHERE video_id = ?`, [
      scan.id,
      oldId,
    ]);
    await db.runAsync(`DELETE FROM user_folder_items WHERE video_id = ?`, [oldId]);
    await db.runAsync(`UPDATE watch_events SET video_id = ? WHERE video_id = ?`, [
      scan.id,
      oldId,
    ]);
    await db.runAsync(`DELETE FROM videos WHERE id = ?`, [oldId]);
  });
}

/** Missing state for private rows (driven by file existence, not the scan). */
export async function setMissingState(
  db: SQLiteDatabase,
  id: string,
  missing: boolean,
): Promise<void> {
  await db.runAsync(`UPDATE videos SET is_missing = ? WHERE id = ?`, [
    missing ? 1 : 0,
    id,
  ]);
}

/** One-shot metadata back-fill for private rows created without duration. */
export async function backfillDuration(
  db: SQLiteDatabase,
  id: string,
  durationMs: number,
): Promise<void> {
  await db.runAsync(
    `UPDATE videos SET duration_ms = ? WHERE id = ? AND duration_ms = 0`,
    [durationMs, id],
  );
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

/* ------------------------------------------------------------------ */
/* v6.1 — in-app rename (display-name override) */
/* ------------------------------------------------------------------ */

/** Sets / clears the user's display-name override for a video. The file on
 *  disk is NEVER touched — the override lives only in the DB and survives
 *  every MediaStore rescan (sync upserts never write this column). An empty
 *  / whitespace name clears the override (back to the file's filename). */
export async function setCustomName(
  db: SQLiteDatabase,
  id: string,
  name: string | null,
): Promise<void> {
  const trimmed = name == null ? '' : name.trim();
  await db.runAsync(`UPDATE videos SET custom_name = ? WHERE id = ?`, [
    trimmed.length === 0 ? null : trimmed,
    id,
  ]);
}

/* ------------------------------------------------------------------ */
/* v6.1 — watch events (إحصائيات المشاهدة) */
/* ------------------------------------------------------------------ */

/** Append-only watch record; written alongside the watched_ms accumulation. */
export async function recordWatchEvent(
  db: SQLiteDatabase,
  videoId: string,
  watchedMs: number,
  occurredAt: number,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO watch_events (video_id, watched_ms, occurred_at) VALUES (?, ?, ?)`,
    [videoId, watchedMs, occurredAt],
  );
}

type WatchAggRow = {
  video_id: string;
  folder_id: string;
  display: string;
  total_ms: number;
  plays: number;
};

/** Aggregated watch totals per video since a timestamp (0 = all time).
 *  `display` is COALESCE(custom_name, filename) so renamed videos rank
 *  under their in-app name. */
export async function getWatchAggregatesSince(
  db: SQLiteDatabase,
  sinceMs: number,
): Promise<WatchAggRow[]> {
  const rows = await db.getAllAsync<Record<string, unknown>>(
    `SELECT we.video_id AS video_id,
            v.folder_id AS folder_id,
            COALESCE(v.custom_name, v.filename) AS display,
            SUM(we.watched_ms) AS total_ms,
            COUNT(we.id) AS plays
       FROM watch_events we
       JOIN videos v ON v.id = we.video_id
      WHERE we.occurred_at >= ?
      GROUP BY we.video_id
      ORDER BY total_ms DESC`,
    [sinceMs],
  );
  return rows.map((r) => ({
    video_id: String(r.video_id),
    folder_id: String(r.folder_id),
    display: String(r.display),
    total_ms: Number(r.total_ms),
    plays: Number(r.plays),
  }));
}

/** Deletes watch events for videos that no longer have a row (belt-and-braces
 *  FK hygiene; the table has no FK so orphan rows can't cascade). */
export async function pruneOrphanWatchEvents(db: SQLiteDatabase): Promise<void> {
  await db.runAsync(
    `DELETE FROM watch_events WHERE video_id NOT IN (SELECT id FROM videos)`,
  );
}

/* ------------------------------------------------------------------ */
/* v8 — file sizes + watch totals (advanced sort, space analyzer) */
/* ------------------------------------------------------------------ */

export async function setVideoSize(db: SQLiteDatabase, id: string, sizeBytes: number): Promise<void> {
  await db.runAsync(`UPDATE videos SET size_bytes = ? WHERE id = ?`, [sizeBytes, id]);
}

/** Total recorded watch time per video (ms), from the append-only events. */
export async function getWatchTotals(db: SQLiteDatabase): Promise<Map<string, number>> {
  const rows = await db.getAllAsync<{ video_id: string; total_ms: number }>(
    `SELECT video_id, SUM(watched_ms) AS total_ms FROM watch_events GROUP BY video_id`,
  );
  const out = new Map<string, number>();
  for (const r of rows) {
    out.set(String(r.video_id), Number(r.total_ms));
  }
  return out;
}

/** Prompt 6: points the row at its encrypted file. Guarded by the OLD uri so
 *  a row that was moved/deleted while the file was being encrypted is never
 *  touched. Returns true when the row was updated. */
export async function markEncrypted(
  db: SQLiteDatabase,
  id: string,
  v: { oldUri: string; newUri: string },
): Promise<boolean> {
  const res = await db.runAsync(
    `UPDATE videos SET uri = ?, is_encrypted = 1 WHERE id = ? AND uri = ? AND is_encrypted = 0 AND storage = 'private'`,
    [v.newUri, id, v.oldUri],
  );
  return res.changes > 0;
}

/** Prompt 6/7: the reverse — the row points at a plain file again. */
export async function markDecrypted(
  db: SQLiteDatabase,
  id: string,
  v: { oldUri: string; newUri: string },
): Promise<boolean> {
  const res = await db.runAsync(
    `UPDATE videos SET uri = ?, is_encrypted = 0 WHERE id = ? AND uri = ? AND is_encrypted = 1 AND storage = 'private'`,
    [v.newUri, id, v.oldUri],
  );
  return res.changes > 0;
}

/** Points a private row at a restored file (recovery from the hold folder). */
export async function restoreRowFile(
  db: SQLiteDatabase,
  id: string,
  v: { uri: string; isEncrypted: boolean },
): Promise<void> {
  await db.runAsync(
    `UPDATE videos SET uri = ?, is_encrypted = ?, is_missing = 0 WHERE id = ? AND storage = 'private'`,
    [v.uri, v.isEncrypted ? 1 : 0, id],
  );
}
