import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Tiny key/value settings table (plan 4).
 */
export const SETTINGS_KEYS = {
  // Disguise facade (calculator/notes/weather) shown when the icon is disguised. Default OFF.
  facadeEnabled: 'facade_enabled',
  // The facade entry key (digits, salted SHA-256 row). Absent = the default 123.
  facadeKey: 'facade_key',
  lastSyncAt: 'last_sync_at',
  // 8.2.0 — the user's multi-select batch size (5/10/20/40/50, default 20).
  selectionCap: 'selection_cap',
  hapticsEnabled: 'haptics_enabled',
  defaultSpeed: 'default_speed',
  hideWatched: 'hide_watched',
  // v2.1 (v3.1: `muted` / `mute_on_launch` removed — the mute state is a
  // session value now; leftover rows in old installs are simply ignored)
  // v7.4.1 — launch preference: start every app launch muted (default ON)
  startMuted: 'start_muted',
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
  // v3.2 — edge gestures (brightness / volume)
  edgeGesturesEnabled: 'edge_gestures_enabled',
  // v4.2 — super security: FLAG_SECURE screenshot blocking (default ON)
  blockScreenshots: 'block_screenshots',
  // v6.0 — auto-scroll to the next reel when a video ends (default OFF)
  autoScrollEnabled: 'auto_scroll_enabled',
  // v6.1 — picture-in-picture: keep watching in a floating window when the
  // app goes to the background (default ON)
  pipEnabled: 'pip_enabled',
  // v6.0 — app-lock PIN (4 digits, PBKDF2 salt + hash; separate from the
  // hidden-folder password)
  appLockPinSalt: 'app_lock_pin_salt',
  appLockPinHash: 'app_lock_pin_hash',
  // prompt 5 — the decoy PIN (same pin1$/pin2$ row format as the real PIN)
  decoyPinSalt: 'decoy_pin_salt',
  decoyPinHash: 'decoy_pin_hash',
  // which lock method the stored decoy secret belongs to (absent on a PIN-era row = 'pin')
  decoyKind: 'decoy_kind',
  // v6.9 — the app lock's METHOD MODEL: the primary method
  // (pin/password/pattern/biometric), the optional biometric companion,
  // and the password/pattern secrets (salted PBKDF2 rows like the hidden
  // folder password — the PIN keeps its own instant pin1$ scheme).
  appLockMethod: 'app_lock_method',
  appLockBiometricAlso: 'app_lock_biometric_also',
  appLockPasswordSalt: 'app_lock_password_salt',
  appLockPasswordHash: 'app_lock_password_hash',
  appLockPatternSalt: 'app_lock_pattern_salt',
  appLockPatternHash: 'app_lock_pattern_hash',
  // L-08 — the SHARED wrong-attempt counter is persisted: force-closing the
  // app from recents must not reset the 5-tries → 30s cooldown.
  appLockFails: 'app_lock_fails',
  appLockLevel: 'app_lock_level',
  appLockLockUntil: 'app_lock_lock_until',
  // Same rule for the hidden-folder password: its counter/deadline/ladder are
  // persisted too, or a kill-and-reopen hands out fresh tries there as well.
  hiddenPwFails: 'hidden_pw_fails',
  hiddenPwLevel: 'hidden_pw_level',
  hiddenPwLockUntil: 'hidden_pw_lock_until',
  // v6.4 — appearance customization: icon shape (default/outline/filled/sharp).

  iconStyle: 'icon_style',
  // v6.5 — icon customization, round two: a global icon SIZE scale and the
  // shape of the tinted icon chips (settings rows / tiles / group headers).
  iconSizeScale: 'icon_size_scale',
  iconChipStyle: 'icon_chip_style',
  // v6.5 — search customization: live suggestions while typing, the idle
  // hashtag/recent-search chip row, and the persisted recent-search history.
  searchSuggestionsEnabled: 'search_suggestions_enabled',
  searchHashtagsEnabled: 'search_hashtags_enabled',
  searchHistory: 'search_history',
  // v2.4
  vaultMigrationDeniedAt: 'vault_migration_denied_at',
  // v3.2 — interrupted-batch journal (services/deleteRecovery.ts): gallery
  // originals whose rows were already flipped to private; boot recovery
  // finishes their delete if the process died during the system dialog.
  pendingGalleryDeletes: 'pending_gallery_deletes',
  // 8.3.0 — external storage migration (services/storageMigration.ts).
  // The base uri once the neutral external folder is initialized
  // (file:///storage/emulated/0/.sys_data_01).
  externalStorageRootUri: 'external_storage_root_uri',
  // 'internal' until he migrates and confirms; 'external' afterwards.
  storageTargetMode: 'storage_target_mode',
  // JSON MigrationState: status/mode/lastVideoId/movedCount/movedBytes/...
  storageMigrationState: 'storage_migration_state',
  // JSON cleanup ledger of Option B (videoId -> old internal uri), deleted
  // only when he presses «تأكيد وحذف النسخ الداخلية القديمة».
  storageMigrationLedger: 'storage_migration_ledger',
  storageCleanupLog: 'storage_cleanup_log',
  // 8.3.0 — playback cache policy (domain/playbackCache.ts).
  playbackWindowBefore: 'playback_window_before',
  playbackWindowAfter: 'playback_window_after',
  playbackWarmMax: 'playback_warm_max',
  autoClearPlayCacheOnExit: 'auto_clear_play_cache_on_exit',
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
