import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Tiny key/value settings table (plan 4).
 */
export const SETTINGS_KEYS = {
  muted: 'muted',
  lastSyncAt: 'last_sync_at',
  hapticsEnabled: 'haptics_enabled',
  defaultSpeed: 'default_speed',
  hideWatched: 'hide_watched',
} as const;

export async function getSetting(
  db: SQLiteDatabase,
  key: string,
  fallback: string | null = null,
): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM settings WHERE key = ?',
    [key],
  );
  return row ? String(row.value) : fallback;
}

export async function setSetting(db: SQLiteDatabase, key: string, value: string): Promise<void> {
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value],
  );
}
