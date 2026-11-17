import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Migrations keyed by PRAGMA user_version (plan 4). v1 = initial schema.
 * Fresh DB reaches the latest version; re-running is idempotent.
 */
export const CURRENT_DB_VERSION = 7;

const MIGRATION_V1_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY,
    album_title TEXT NOT NULL,
    display_name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS videos (
    id TEXT PRIMARY KEY,
    uri TEXT NOT NULL,
    filename TEXT NOT NULL,
    folder_id TEXT NOT NULL REFERENCES folders(id),
    duration_ms INTEGER NOT NULL,
    width INTEGER,
    height INTEGER,
    file_created_at INTEGER NOT NULL,
    file_modified_at INTEGER,
    added_to_library_at INTEGER NOT NULL,
    is_missing INTEGER NOT NULL DEFAULT 0,
    watched_ms INTEGER NOT NULL DEFAULT 0,
    is_seen INTEGER NOT NULL DEFAULT 0,
    seen_at INTEGER,
    liked INTEGER NOT NULL DEFAULT 0,
    liked_at INTEGER,
    playback_rate REAL NOT NULL DEFAULT 1.0,
    category TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_videos_folder ON videos(folder_id, is_missing)`,
  `CREATE INDEX IF NOT EXISTS idx_videos_seen ON videos(is_seen, is_missing)`,
  `CREATE INDEX IF NOT EXISTS idx_videos_liked ON videos(liked, is_missing)`,
  `CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_comments_video ON comments(video_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
];

/** v2 (Phase 2 settings): per-video "user picked a speed" flag.
 *
 * A global default speed setting was added; a video follows it until the user
 * picks a speed for that video explicitly (then playback_rate_custom = 1).
 * The UPDATE back-fills the flag for existing installs so previously
 * customized rates (anything != 1.0) keep playing as the user set them
 * instead of jumping to the new global default.
 */
const MIGRATION_V2_STATEMENTS: readonly string[] = [
  `ALTER TABLE videos ADD COLUMN playback_rate_custom INTEGER NOT NULL DEFAULT 0`,
  `UPDATE videos SET playback_rate_custom = 1 WHERE playback_rate <> 1.0`,
];

/** v3 (v2.1 hidden folder): per-video "moved to the hidden folder" flag.
 *
 * Hiding is a flag, NOT a folder move: the video keeps its folder_id so
 * sync/relink/likes/comments/watch-state are untouched, and un-hiding is a
 * single UPDATE back to 0.
 */
const MIGRATION_V3_STATEMENTS: readonly string[] = [
  `ALTER TABLE videos ADD COLUMN is_hidden INTEGER NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS idx_videos_hidden ON videos(is_hidden, is_missing)`,
];

/** v4 (v2.4 private storage): where the file physically lives.
 *
 * 'gallery' rows mirror MediaStore; 'private' rows live in the app sandbox
 * (link downloads + the hidden vault) and are exempt from the MediaStore diff:
 * their missing state comes from a file-existence check instead of the scan.
 */
const MIGRATION_V4_STATEMENTS: readonly string[] = [
  `ALTER TABLE videos ADD COLUMN storage TEXT NOT NULL DEFAULT 'gallery'`,
  `CREATE INDEX IF NOT EXISTS idx_videos_storage ON videos(storage, is_missing)`,
];

/** v5 (v2.6 app-only videos): the per-video "خاص بالتطبيق" flag.
 *
 * v2.5 kept app-only videos in a SEPARATE pseudo folder ('private'), which
 * overwrote their original folder_id. v2.6 removes that folder: privacy is a
 * per-video mark instead, and the row stays in its folder (badge in the UI).
 * The UPDATE migrates installs coming from v2.5: their private-folder rows
 * become is_private=1. The original folder was already lost in v2.5 (the
 * gallery original was deleted), so those rows land in 'unsorted' — the next
 * gallery sync cannot recover the old album (the file is sandbox-only now).
 */
const MIGRATION_V5_STATEMENTS: readonly string[] = [
  `ALTER TABLE videos ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0`,
  `UPDATE videos SET is_private = 1, folder_id = 'unsorted' WHERE storage = 'private' AND is_hidden = 0 AND folder_id = 'private'`,
];

/** v6 (v6.1 in-app rename + watch stats):
 * - custom_name: the user's display-name override for a video (NULL = show
 *   the file's filename). The FILE on disk is never touched — MediaStore
 *   filenames are re-upserted by every sync, so an override COLUMN survives
 *   rescans and works for gallery AND app-private videos alike.
 * - watch_events: append-only "video X was watched for Y ms at time Z" rows
 *   written by the watch tracker alongside watched_ms. Powers the v6.1
 *   «إحصائيات المشاهدة» screen (weekly / all-time, top folders & videos). */
const MIGRATION_V6_STATEMENTS: readonly string[] = [
  `ALTER TABLE videos ADD COLUMN custom_name TEXT`,
  `CREATE TABLE IF NOT EXISTS watch_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    video_id TEXT NOT NULL,
    watched_ms INTEGER NOT NULL,
    occurred_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_watch_events_time ON watch_events(occurred_at)`,
  `CREATE INDEX IF NOT EXISTS idx_watch_events_video ON watch_events(video_id, occurred_at)`,
];

/** v7 (v6.5 user-created folders — «مجلداتي»):
 * - user_folders: the folders the USER creates in-app (name + a chosen
 *   icon). Completely separate from the device-album `folders` table — a
 *   user folder is a PLAYLIST: a video keeps its real folder_id and may sit
 *   in any number of user folders.
 * - user_folder_items: the ordered membership rows (position = add order).
 *   Missing/hidden videos are filtered at read time, exactly like feeds. */
const MIGRATION_V7_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS user_folders (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT 'folder',
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS user_folder_items (
    folder_id TEXT NOT NULL REFERENCES user_folders(id) ON DELETE CASCADE,
    video_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (folder_id, video_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_folder_items ON user_folder_items(folder_id, position)`,
];

/** Applies all pending migrations. Idempotent. */
export async function runMigrations(db: SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;

  if (version < 1) {
    for (const statement of MIGRATION_V1_STATEMENTS) {
      await db.execAsync(statement);
    }
    await db.execAsync(`PRAGMA user_version = 1`);
    version = 1;
  }

  if (version < 2) {
    for (const statement of MIGRATION_V2_STATEMENTS) {
      await db.execAsync(statement);
    }
    await db.execAsync(`PRAGMA user_version = 2`);
    version = 2;
  }

  if (version < 3) {
    for (const statement of MIGRATION_V3_STATEMENTS) {
      await db.execAsync(statement);
    }
    await db.execAsync(`PRAGMA user_version = 3`);
    version = 3;
  }

  if (version < 4) {
    for (const statement of MIGRATION_V4_STATEMENTS) {
      await db.execAsync(statement);
    }
    await db.execAsync(`PRAGMA user_version = 4`);
    version = 4;
  }

  if (version < 5) {
    for (const statement of MIGRATION_V5_STATEMENTS) {
      await db.execAsync(statement);
    }
    await db.execAsync(`PRAGMA user_version = 5`);
    version = 5;
  }

  if (version < 6) {
    for (const statement of MIGRATION_V6_STATEMENTS) {
      await db.execAsync(statement);
    }
    await db.execAsync(`PRAGMA user_version = 6`);
    version = 6;
  }

  if (version < 7) {
    for (const statement of MIGRATION_V7_STATEMENTS) {
      await db.execAsync(statement);
    }
    await db.execAsync(`PRAGMA user_version = 7`);
    version = 7;
  }

  if (version > CURRENT_DB_VERSION) {
    // DB created by a newer app build — do not attempt to downgrade.
    return;
  }
}

export { MIGRATION_V1_STATEMENTS, MIGRATION_V2_STATEMENTS, MIGRATION_V3_STATEMENTS, MIGRATION_V4_STATEMENTS, MIGRATION_V5_STATEMENTS, MIGRATION_V6_STATEMENTS, MIGRATION_V7_STATEMENTS };
