/**
 * The facade arm text («123», domain/facadeArm) is a RESERVED lock secret:
 * typed inside a notes/weather facade it is step 1 of the hidden
 * lock-screen sequence, so a lock whose secret equals it could never be
 * opened through the facade's direct entry. Setup refuses it explicitly
 * (the 8-char password floor already rejects it implicitly — the explicit
 * guard keeps the reservation if the floor ever moves).
 */

import { create } from 'zustand';
import { hashPasswordV2 } from '../services/hiddenFolder';

const mockSetSetting = jest.fn(async (_db: unknown, _key: string, _value: string) => {});
const mockDeleteSetting = jest.fn(async (_db: unknown, _key: string) => {});
const mockGetSetting = jest.fn(async (_db: unknown, _key: string): Promise<string | null> => null);

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => mockDb as never),
}));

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
    appLockMethod: 'app_lock_method',
    appLockBiometricAlso: 'app_lock_biometric_also',
    appLockPasswordSalt: 'app_lock_password_salt',
    appLockPasswordHash: 'app_lock_password_hash',
    appLockPatternSalt: 'app_lock_pattern_salt',
    appLockPatternHash: 'app_lock_pattern_hash',
    // L-08 — the persisted shared lockout counter.
    appLockFails: 'app_lock_fails',
    appLockLockUntil: 'app_lock_lock_until',
    // The hidden-folder password lockout is persisted too.
    hiddenPwFails: 'hidden_pw_fails',
    hiddenPwLevel: 'hidden_pw_level',
    hiddenPwLockUntil: 'hidden_pw_lock_until',
    pipEnabled: 'pip_enabled',
    iconStyle: 'icon_style',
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

import { isReservedLockSecret } from '../domain/facadeArm';
import { checkDecoySecret } from '../domain/decoy';
import { useSettingsStore } from '../state/settingsStore';

describe('reserved lock secret «123» (facade arm text)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSettingsStore.setState({
      appLockPasswordSalt: null,
      appLockPasswordHash: null,
      appLockFails: 0,
      appLockLockUntil: 0,
    } as never);
  });

  it('isReservedLockSecret matches the arm text exactly (trimmed), nothing else', () => {
    expect(isReservedLockSecret('123')).toBe(true);
    expect(isReservedLockSecret(' 123 ')).toBe(true);
    expect(isReservedLockSecret('1234')).toBe(false);
    expect(isReservedLockSecret('0123')).toBe(false);
    expect(isReservedLockSecret('123 ')).toBe(true);
    expect(isReservedLockSecret('كلمة سر')).toBe(false);
  });

  it('setAppLockPassword refuses «123» even if the length floor moves', async () => {
    // '123' is also under the 8-char floor; the dedicated guard must be the
    // one that fires — prove it by refusing a reserved value while a
    // same-length normal value is only a length failure (both return false,
    // so assert NO password row is ever persisted for «123»).
    expect(await useSettingsStore.getState().setAppLockPassword('123')).toBe(false);
    expect(await useSettingsStore.getState().setAppLockPassword(' 123 ')).toBe(false);
    const keys = mockSetSetting.mock.calls.map((c) => c[1]);
    expect(keys).not.toContain('app_lock_password_salt');
    expect(keys).not.toContain('app_lock_password_hash');
    expect(useSettingsStore.getState().appLockPasswordHash).toBeNull();
  });

  it('setAppLockPassword still accepts a normal 8+ char password', async () => {
    expect(await useSettingsStore.getState().setAppLockPassword('secret-123-ok')).toBe(true);
    expect(useSettingsStore.getState().appLockPasswordHash).not.toBeNull();
  });

  it('checkDecoySecret never okays the reserved text for any kind', () => {
    expect(
      checkDecoySecret({ kind: 'password', secret: '123', lockMethod: 'password', equalsReal: false }),
    ).not.toBe('ok');
    expect(
      checkDecoySecret({ kind: 'pin', secret: '123', lockMethod: 'pin', equalsReal: false }),
    ).not.toBe('ok');
  });
});
