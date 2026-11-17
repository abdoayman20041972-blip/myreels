/**
 * v6.0 — app-lock PIN lifecycle (settingsStore).
 *
 * Mirrors the hidden-password lifecycle but a SEPARATE salt+hash pair, and
 * the PIN is exactly 4 digits. The lockout counters are session-only.
 *
 * v6.5 — the PIN rows moved to the INSTANT pin1$ scheme (one native SHA-256;
 * see services/appPin) — set is instant and a legacy PBKDF2 row upgrades on
 * its first successful verify.
 */
jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => mockDb as never),
}));

import { create } from 'zustand';
import { hashPasswordV2 } from '../services/hiddenFolder';

const mockSetSetting = jest.fn(async (_db: unknown, _key: string, _value: string) => {});
const mockDeleteSetting = jest.fn(async (_db: unknown, _key: string) => {});
const mockGetSetting = jest.fn(async (_db: unknown, _key: string) => null);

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
    appLockPinSalt: 'app_lock_pin_salt',
    appLockPinHash: 'app_lock_pin_hash',
    iconStyle: 'icon_style',
    fontFamily: 'font_family',
    iconSizeScale: 'icon_size_scale',
    iconChipStyle: 'icon_chip_style',
    searchSuggestionsEnabled: 'search_suggestions_enabled',
    searchHashtagsEnabled: 'search_hashtags_enabled',
    searchHistory: 'search_history',
  },
  getSetting: (...args: unknown[]) => mockGetSetting(...(args as [unknown, string])) as never,
  setSetting: (...args: unknown[]) => mockSetSetting(...(args as [unknown, string, string])) as never,
  deleteSetting: (...args: unknown[]) => mockDeleteSetting(...(args as [unknown, string])) as never,
}));

const mockDb = {};

import { useSettingsStore } from '../state/settingsStore';

describe('settingsStore app-lock PIN (v6.0)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSettingsStore.setState({
      appLockPinSalt: null,
      appLockPinHash: null,
      appLockPinFails: 0,
      appLockPinLockUntil: 0,
      hiddenPwSalt: null,
      hiddenPwHash: null,
    } as never);
  });

  it('setAppLockPin accepts exactly 4 digits and persists salt+hash', async () => {
    const ok = await useSettingsStore.getState().setAppLockPin('1379');
    expect(ok).toBe(true);
    const s = useSettingsStore.getState();
    expect(s.appLockPinSalt).toMatch(/^[0-9a-f]{32}$/);
    // v6.5 — the instant pin1$ scheme (one native SHA-256).
    expect(s.appLockPinHash).toMatch(/^pin1\$/);
    const keys = mockSetSetting.mock.calls.map((c) => c[1]);
    expect(keys).toContain('app_lock_pin_salt');
    expect(keys).toContain('app_lock_pin_hash');
  });

  it('setAppLockPin rejects anything that is not 4 digits', async () => {
    for (const bad of ['137', '13790', '12a9', ' 1234 7', '0000\nx']) {
      // '0000\nx' trims to 6 chars; ' 1234 7' is not digits-only after trim.
      const ok = await useSettingsStore.getState().setAppLockPin(bad);
      expect(ok).toBe(false);
    }
    expect(useSettingsStore.getState().appLockPinHash).toBeNull();
  });

  it('verifyAppLockPin accepts the right PIN and rejects a wrong one', async () => {
    await useSettingsStore.getState().setAppLockPin('4242');
    await expect(useSettingsStore.getState().verifyAppLockPin('4242')).resolves.toBe(true);
    await expect(useSettingsStore.getState().verifyAppLockPin('4243')).resolves.toBe(false);
  });

  it('the app PIN is independent of the hidden-folder password', async () => {
    await useSettingsStore.getState().setAppLockPin('9090');
    await useSettingsStore.getState().setHiddenPassword('hello123');
    await expect(useSettingsStore.getState().verifyAppLockPin('9090')).resolves.toBe(true);
    await expect(useSettingsStore.getState().verifyHiddenPassword('hello123')).resolves.toBe(true);
    // The hidden password does NOT open the app lock and vice versa.
    await expect(useSettingsStore.getState().verifyAppLockPin('hello123')).resolves.toBe(false);
    await expect(useSettingsStore.getState().verifyHiddenPassword('9090')).resolves.toBe(false);
  });

  it('5 wrong PINs engage the 30s cooldown; a success resets the counters', async () => {
    await useSettingsStore.getState().setAppLockPin('1357');
    let state = null;
    for (let i = 0; i < 4; i += 1) {
      state = useSettingsStore.getState().registerAppLockPinFailure();
    }
    // The 4th miss counts 4, no cooldown yet.
    expect(state?.fails).toBe(4);
    expect(state?.lockedUntil).toBe(0);
    // The 5th miss engages the 30s cooldown and resets the counter.
    state = useSettingsStore.getState().registerAppLockPinFailure();
    expect(state?.fails).toBe(0);
    expect(state?.lockedUntil).toBeGreaterThan(Date.now() + 25_000);
    useSettingsStore.getState().resetAppLockPinFailures();
    expect(useSettingsStore.getState().appLockPinFails).toBe(0);
    expect(useSettingsStore.getState().appLockPinLockUntil).toBe(0);
  });

  it('a legacy v2$ row upgrades to pin1$ after its first successful verify', async () => {
    // Plant a pre-v6.5 PBKDF2 row (tiny iteration count — tests stay fast).
    const legacyHash = hashPasswordV2('7777', '0123abcd', 3);
    useSettingsStore.setState({
      appLockPinSalt: '0123abcd',
      appLockPinHash: legacyHash,
    } as never);
    await expect(useSettingsStore.getState().verifyAppLockPin('7777')).resolves.toBe(true);
    const s = useSettingsStore.getState();
    expect(s.appLockPinHash).toMatch(/^pin1\$/);
    expect(s.appLockPinSalt).not.toBe('0123abcd'); // a fresh salt ships with it
  });

  it('clearAppLockPin wipes the secret and the session counters', async () => {
    await useSettingsStore.getState().setAppLockPin('2468');
    useSettingsStore.getState().registerAppLockPinFailure();
    await useSettingsStore.getState().clearAppLockPin();
    const s = useSettingsStore.getState();
    expect(s.appLockPinSalt).toBeNull();
    expect(s.appLockPinHash).toBeNull();
    expect(s.appLockPinFails).toBe(0);
    expect(s.appLockPinLockUntil).toBe(0);
    await expect(useSettingsStore.getState().verifyAppLockPin('2468')).resolves.toBe(false);
    const keys = mockDeleteSetting.mock.calls.map((c) => c[1]);
    expect(keys).toContain('app_lock_pin_salt');
    expect(keys).toContain('app_lock_pin_hash');
  });
});

// Keep the zustand import referenced (type-only module shape check).
void create;
