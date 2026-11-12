import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Tiny key/value settings table (plan 4).
 */
export const SETTINGS_KEYS = {
  lastSyncAt: 'last_sync_at',
  hapticsEnabled: 'haptics_enabled',
  defaultSpeed: 'default_speed',
  hideWatched: 'hide_watched',
  // v2.1 (v3.1: `muted` / `mute_on_launch` removed — the mute state is a
  // session value now; leftover rows in old installs are simply ignored)
  appLockEnabled: 'app_lock_enabled',
  lockTimeoutSec: 'lock_timeout_sec',
  hiddenFolderVisible: 'hidden_folder_visible',
  hiddenPwSalt: 'hidden_pw_salt',
  hiddenPwHash: 'hidden_pw_hash',
  accentColor: 'accent_color',
  showActionLabels: 'show_action_labels',
  showFolderChip: 'show_folder_chip',
  showFilename: 'show_filename',
  progressThickness: 'progress_thickness',
  // v2.2
  hiddenBiometricUnlock: 'hidden_biometric_unlock',
  dailyDeleteEnabled: 'daily_delete_enabled',
  lastDailyDeleteAt: 'last_daily_delete_at',
  // v3.2 — edge gestures (brightness / volume)
  edgeGesturesEnabled: 'edge_gestures_enabled',
  // v4.2 — super security: FLAG_SECURE screenshot blocking (default ON)
  blockScreenshots: 'block_screenshots',
  // v2.3 (legacy single server — migrated to the v5.0 list on first read)
  cobaltServerUrl: 'cobalt_server_url',
  cobaltApiKey: 'cobalt_api_key',
  // v5.0 — ordered list of cobalt servers, stored as JSON
  cobaltServers: 'cobalt_servers',
  // v5.5 — cross-download server health (circuit breaker), stored as JSON
  // (domain/serverHealth.ts); connectivity failures across downloads trip a
  // cooldown that resolveViaServers respects.
  cobaltServerHealth: 'cobalt_server_health',
  // v5.1 — share-in auto download
  autoDownloadOnShare: 'auto_download_on_share',
  // v5.1.1 — local notifications for background download results
  downloadNotificationsEnabled: 'download_notifications_enabled',
  // v2.4
  vaultMigrationDeniedAt: 'vault_migration_denied_at',
  // v3.2 — interrupted-batch journal (services/deleteRecovery.ts): gallery
  // originals whose rows were already flipped to private; boot recovery
  // finishes their delete if the process died during the system dialog.
  pendingGalleryDeletes: 'pending_gallery_deletes',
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

/** v2.1: removes a key entirely (password teardown). */
export async function deleteSetting(db: SQLiteDatabase, key: string): Promise<void> {
  await db.runAsync('DELETE FROM settings WHERE key = ?', [key]);
}
