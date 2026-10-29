import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Migrations keyed by PRAGMA user_version (plan 4). v1 = initial schema.
 * Fresh DB reaches v1; re-running is idempotent.
 */
export const CURRENT_DB_VERSION = 1;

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

/** Applies all pending migrations. Idempotent. */
export async function runMigrations(db: SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;

  if (version < 1) {
    for (const statement of MIGRATION_V1_STATEMENTS) {
      await db.execAsync(statement);
    }
    await db.execAsync(`PRAGMA user_version = ${CURRENT_DB_VERSION}`);
    version = CURRENT_DB_VERSION;
  }

  if (version > CURRENT_DB_VERSION) {
    // DB created by a newer app build — do not attempt to downgrade.
    return;
  }
}

export { MIGRATION_V1_STATEMENTS };
