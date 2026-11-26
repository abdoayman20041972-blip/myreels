/**
 * PART-1 audit (Phase 5) — security test: secrets never reach storage, the
 * diagnostic log, or error messages in plaintext.
 *
 * Runs the REAL settingsStore actions (PIN / password / hidden-password set,
 * wrong verifies, failure registration) against a capturing fake settings
 * repo, with expo-crypto's digest mocked to an OPAQUE value locally (the
 * global jest.setup.js mock now runs a REAL SHA-256 via node:crypto; a local
 * FNV digest is kept here anyway so the "hash" can never embed the secret
 * even accidentally, keeping the plaintext assertions meaningful).
 */

// Opaque, deterministic digest: FNV-1a of the input, hex-encoded. Same input
// -> same digest (verifies work), but the digest never contains the input.
jest.mock('expo-crypto', () => {
  let counter = 0;
  const fnv = (s: string): string => {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  };
  return {
    getRandomBytes: jest.fn((n: number) => {
      counter += 1;
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i += 1) {
        out[i] = (counter * 31 + i * 7) & 0xff;
      }
      return out;
    }),
    getRandomBytesAsync: jest.fn(async (n: number) => {
      counter += 1;
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i += 1) {
        out[i] = (counter * 131 + i * 29) & 0xff;
      }
      return out;
    }),
    digestStringAsync: jest.fn(async (_alg: unknown, data: string) => `${fnv(data)}${fnv(data + 'x')}`),
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  };
});

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fakeDb: true }) as never),
}));

const mockStored = new Map<string, string>();
const mockErrorLogCalls: { message?: string; stack?: string }[] = [];

jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: {
    hapticsEnabled: 'haptics_enabled',
    defaultSpeed: 'default_speed',
    hideWatched: 'hide_watched',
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
    hiddenBiometricUnlock: 'hidden_biometric_unlock',
    dailyDeleteEnabled: 'daily_delete_enabled',
    edgeGesturesEnabled: 'edge_gestures_enabled',
    blockScreenshots: 'block_screenshots',
    autoScrollEnabled: 'auto_scroll_enabled',
    pipEnabled: 'pip_enabled',
    appLockPinSalt: 'app_lock_pin_salt',
    appLockPinHash: 'app_lock_pin_hash',
    iconStyle: 'icon_style',
    iconSizeScale: 'icon_size_scale',
    iconChipStyle: 'icon_chip_style',
    searchSuggestionsEnabled: 'search_suggestions_enabled',
    searchHashtagsEnabled: 'search_hashtags_enabled',
    searchHistory: 'search_history',
    appLockMethod: 'app_lock_method',
    appLockBiometricAlso: 'app_lock_biometric_also',
    appLockPasswordSalt: 'app_lock_password_salt',
    appLockPasswordHash: 'app_lock_password_hash',
    appLockPatternSalt: 'app_lock_pattern_salt',
    appLockPatternHash: 'app_lock_pattern_hash',
    appLockFails: 'app_lock_fails',
    appLockLockUntil: 'app_lock_lock_until',
    lastSyncAt: 'last_sync_at',
    lastDailyDeleteAt: 'last_daily_delete_at',
    pendingGalleryDeletes: 'pending_gallery_deletes',
    vaultMigrationDeniedAt: 'vault_migration_denied_at',
  },
  getSetting: jest.fn(async (_db: unknown, key: string) => mockStored.get(key) ?? null),
  setSetting: jest.fn(async (_db: unknown, key: string, value: string) => {
    mockStored.set(key, value);
  }),
  deleteSetting: jest.fn(async (_db: unknown, key: string) => {
    mockStored.delete(key);
  }),
}));

jest.mock('../ui/errorLog', () => ({
  appendErrorLog: jest.fn((entry: { message?: string; stack?: string }) => {
    mockErrorLogCalls.push(entry);
  }),
}));

jest.mock('../services/appLock', () => ({
  isBiometricAvailable: jest.fn(async () => false),
  authenticateUser: jest.fn(async () => false),
  authBusy: false,
}));

// Modules under test must load AFTER the mocks above; a plain import would
// hoist above them. Same pattern as masterKeyRace.test.ts.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { useSettingsStore } = require('../state/settingsStore');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { appendErrorLog } = require('../ui/errorLog');

const PIN = '7391';
const PASSWORD = 'VaultWord9-plain';
const HIDDEN_PW = 'HiddenWord3-secret';

describe('no secret ever lands in storage or the diagnostic log in plaintext', () => {
  beforeAll(async () => {
    // Exercise every secret-writing action + wrong verifies.
    await useSettingsStore.getState().setAppLockPin(PIN);
    await useSettingsStore.getState().setAppLockPassword(PASSWORD);
    await useSettingsStore.getState().setHiddenPassword(HIDDEN_PW);
    await useSettingsStore.getState().verifyAppLockPin('0000');
    await useSettingsStore.getState().verifyHiddenPassword('definitely-wrong-attempt');
    await useSettingsStore.getState().registerAppLockFailure();
    await useSettingsStore.getState().resetAppLockFailures();
  });

  it('stored settings rows never contain any plaintext secret', () => {
    const secrets = [PIN, PASSWORD, HIDDEN_PW, 'definitely-wrong-attempt'];
    expect(mockStored.size).toBeGreaterThan(0);
    for (const [key, value] of mockStored.entries()) {
      for (const secret of secrets) {
        expect(`${key}=${value}`).not.toContain(secret);
      }
    }
  });

  it('the PIN row uses the pin1$ scheme and the passwords use salted v2 rows', () => {
    expect(mockStored.get('app_lock_pin_hash')?.startsWith('pin1$')).toBe(true);
    expect(mockStored.get('app_lock_password_hash')?.startsWith('v2$')).toBe(true);
    expect(mockStored.get('hidden_pw_hash')?.startsWith('v2$')).toBe(true);
    // Salts are hex, not derived from the secret.
    expect(mockStored.get('app_lock_pin_salt')).toMatch(/^[0-9a-f]+$/);
    expect(mockStored.get('hidden_pw_salt')).toMatch(/^[0-9a-f]+$/);
  });

  it('the correct secrets still verify (the opaque mock is deterministic)', async () => {
    await expect(useSettingsStore.getState().verifyAppLockPin(PIN)).resolves.toBe(true);
    await expect(useSettingsStore.getState().verifyAppLockPassword(PASSWORD)).resolves.toBe(true);
    await expect(useSettingsStore.getState().verifyHiddenPassword(HIDDEN_PW)).resolves.toBe(true);
  });

  it('no diagnostic-log entry contains any plaintext secret', () => {
    const secrets = [PIN, PASSWORD, HIDDEN_PW, 'definitely-wrong-attempt'];
    for (const entry of mockErrorLogCalls) {
      const text = `${entry.message ?? ''} ${entry.stack ?? ''}`;
      for (const secret of secrets) {
        expect(text).not.toContain(secret);
      }
    }
  });

  it('wrong attempts do not leak the attempted value into the log', () => {
    // registerAppLockFailure only persists counters.
    expect(mockStored.get('app_lock_fails')).toMatch(/^\d+$/);
    expect(appendErrorLog).not.toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('0000'),
      }),
    );
  });
});
