/**
 * v6.0 — app-lock PIN lifecycle (settingsStore).
 *
 * v6.5 — the PIN rows moved to the INSTANT pin1$ scheme (one native SHA-256;
 * see services/appPin).
 *
 * v6.9 — the METHOD MODEL: the PIN is one of four primary methods now.
 * These tests keep pinning the PIN lifecycle itself + the SHARED lockout
 * counter (appLockFails/appLockLockUntil — method-agnostic since v6.9) +
 * the new method-model actions (enable/disable/companion) as they touch the
 * PIN secret. The full combo matrix lives in lockMethods.test.ts.
 */
jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => mockDb as never),
}));

import { create } from 'zustand';
import { hashPasswordV2 } from '../services/hiddenFolder';

const mockSetSetting = jest.fn(async (_db: unknown, _key: string, _value: string) => {});
const mockDeleteSetting = jest.fn(async (_db: unknown, _key: string) => {});
const mockGetSetting = jest.fn(async (_db: unknown, _key: string): Promise<string | null> => null);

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

describe('settingsStore app-lock PIN (v6.0/v6.9)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSettingsStore.setState({
      appLockEnabled: false,
      appLockPinSalt: null,
      appLockPinHash: null,
      appLockMethod: null,
      appLockBiometricAlso: false,
      appLockPasswordSalt: null,
      appLockPasswordHash: null,
      appLockPatternSalt: null,
      appLockPatternHash: null,
      appLockFails: 0,
      appLockLockUntil: 0,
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

  it('5 wrong attempts (ANY method) engage the 30s cooldown; success resets', async () => {
    await useSettingsStore.getState().setAppLockPin('1357');
    let state = null;
    for (let i = 0; i < 4; i += 1) {
      state = useSettingsStore.getState().registerAppLockFailure();
    }
    // The 4th miss counts 4, no cooldown yet.
    expect(state?.fails).toBe(4);
    expect(state?.lockedUntil).toBe(0);
    // The 5th miss engages the 30s cooldown and resets the counter.
    state = useSettingsStore.getState().registerAppLockFailure();
    expect(state?.fails).toBe(0);
    expect(state?.lockedUntil).toBeGreaterThan(Date.now() + 25_000);
    useSettingsStore.getState().resetAppLockFailures();
    expect(useSettingsStore.getState().appLockFails).toBe(0);
    expect(useSettingsStore.getState().appLockLockUntil).toBe(0);
  });

  it('verifyAppLockSecret dispatches to the ACTIVE method', async () => {
    await useSettingsStore.getState().setAppLockPin('2468');
    useSettingsStore.setState({ appLockMethod: 'pin', appLockEnabled: true } as never);
    await expect(useSettingsStore.getState().verifyAppLockSecret('2468')).resolves.toBe(true);
    await expect(useSettingsStore.getState().verifyAppLockSecret('9999')).resolves.toBe(false);
    // No method / biometric → nothing to verify.
    useSettingsStore.setState({ appLockMethod: 'biometric' } as never);
    await expect(useSettingsStore.getState().verifyAppLockSecret('2468')).resolves.toBe(false);
  });
});

describe('settingsStore method-model app lock (v6.9)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSettingsStore.setState({
      appLockEnabled: false,
      appLockPinSalt: null,
      appLockPinHash: null,
      appLockMethod: null,
      appLockBiometricAlso: false,
      appLockPasswordSalt: null,
      appLockPasswordHash: null,
      appLockPatternSalt: null,
      appLockPatternHash: null,
      appLockFails: 0,
      appLockLockUntil: 0,
    } as never);
  });

  it('enableAppLock records the method and persists the rows', async () => {
    await useSettingsStore.getState().enableAppLock('pattern', false);
    const s = useSettingsStore.getState();
    expect(s.appLockEnabled).toBe(true);
    expect(s.appLockMethod).toBe('pattern');
    expect(s.appLockBiometricAlso).toBe(false);
    const writes = mockSetSetting.mock.calls.map((c) => [c[1], c[2]]);
    expect(writes).toContainEqual(['app_lock_enabled', '1']);
    expect(writes).toContainEqual(['app_lock_method', 'pattern']);
    expect(writes).toContainEqual(['app_lock_biometric_also', '0']);
  });

  it('disableAppLock wipes the method flag AND every app-lock secret', async () => {
    await useSettingsStore.getState().setAppLockPin('2468');
    await useSettingsStore.getState().enableAppLock('pin', false);
    useSettingsStore.getState().registerAppLockFailure();
    await useSettingsStore.getState().disableAppLock();
    const s = useSettingsStore.getState();
    expect(s.appLockEnabled).toBe(false);
    expect(s.appLockMethod).toBeNull();
    expect(s.appLockBiometricAlso).toBe(false);
    expect(s.appLockPinSalt).toBeNull();
    expect(s.appLockPinHash).toBeNull();
    expect(s.appLockPasswordSalt).toBeNull();
    expect(s.appLockPatternHash).toBeNull();
    expect(s.appLockFails).toBe(0);
    expect(s.appLockLockUntil).toBe(0);
    const deleted = mockDeleteSetting.mock.calls.map((c) => c[1]);
    expect(deleted).toContain('app_lock_method');
    expect(deleted).toContain('app_lock_biometric_also');
    expect(deleted).toContain('app_lock_pin_salt');
    expect(deleted).toContain('app_lock_pin_hash');
    expect(deleted).toContain('app_lock_password_salt');
    expect(deleted).toContain('app_lock_pattern_hash');
    // And the off flag is persisted, not deleted.
    const writes = mockSetSetting.mock.calls.map((c) => [c[1], c[2]]);
    expect(writes).toContainEqual(['app_lock_enabled', '0']);
  });

  it('the password secret: set (min 8) → verify → salted PBKDF2 rows', async () => {
    // L-02 — the floor is 8 chars now (was 4): a 7-char password is
    // rejected, an 8-char one is accepted.
    await expect(
      useSettingsStore.getState().setAppLockPassword('1234567'),
    ).resolves.toBe(false); // 7 chars — too short
    expect(useSettingsStore.getState().appLockPasswordHash).toBeNull();
    await expect(useSettingsStore.getState().setAppLockPassword('12345678')).resolves.toBe(
      true,
    );
    const s = useSettingsStore.getState();
    expect(s.appLockPasswordSalt).toMatch(/^[0-9a-f]{32}$/);
    // The v2$ PBKDF2 format — same scheme as the hidden-folder password.
    expect(s.appLockPasswordHash).toMatch(/^v2\$\d+\$/);
    // The secret itself never appears anywhere near the rows.
    expect(JSON.stringify(s)).not.toContain('12345678');
    await expect(useSettingsStore.getState().verifyAppLockPassword('12345678')).resolves.toBe(
      true,
    );
    await expect(useSettingsStore.getState().verifyAppLockPassword('wrongwrong')).resolves.toBe(false);
  });

  it('the pattern secret: set (min 4 dots) → verify → encoded + hashed, never plain', async () => {
    await expect(useSettingsStore.getState().setAppLockPattern([0, 4, 8])).resolves.toBe(false); // 3 dots
    await expect(useSettingsStore.getState().setAppLockPattern([0, 4, 8, 5])).resolves.toBe(true);
    const s = useSettingsStore.getState();
    expect(s.appLockPatternSalt).toMatch(/^[0-9a-f]{32}$/);
    expect(s.appLockPatternHash).toMatch(/^pin1\$[0-9a-f]{32}\$/);
    // The dot order is never stored in the clear.
    // (the test digest mock echoes its input, so check the row shape instead)
    expect(s.appLockPatternHash?.split('$')[2]).not.toBe('0-4-8-5');
    await expect(useSettingsStore.getState().verifyAppLockPattern([0, 4, 8, 5])).resolves.toBe(
      true,
    );
    await expect(useSettingsStore.getState().verifyAppLockPattern([0, 4, 8, 6])).resolves.toBe(
      false,
    );
  });
});

// Keep the zustand import referenced (type-only module shape check).
void create;

describe('phase-1 hardening: L-05 fail-open, L-06 secret hygiene, L-08 persisted lockout', () => {
  /** Key-based getSetting mock — hydrate reads by key, order-independent. */
  function mockSettings(map: Record<string, string | null>): void {
    mockGetSetting.mockImplementation(async (_db: unknown, key: string) => map[key] ?? null);
  }

  beforeEach(() => {
    jest.clearAllMocks();
    mockSettings({});
    useSettingsStore.setState({
      appLockEnabled: false,
      appLockPinSalt: null,
      appLockPinHash: null,
      appLockMethod: null,
      appLockBiometricAlso: false,
      appLockPasswordSalt: null,
      appLockPasswordHash: null,
      appLockPatternSalt: null,
      appLockPatternHash: null,
      appLockFails: 0,
      appLockLockUntil: 0,
      hiddenPwFails: 0,
      hiddenPwLockUntil: 0,
      hiddenPwLevel: 0,
    } as never);
  });

  it('L-05: an enabled PIN lock whose secret row is MISSING fails OPEN', async () => {
    // Corrupt upgrade / tampered DB: enabled + method, but no salt/hash.
    mockSettings({ app_lock_enabled: '1', app_lock_method: 'pin' });
    await useSettingsStore.getState().hydrate();
    const s = useSettingsStore.getState();
    // The user is NOT stranded behind an unanswerable lock.
    expect(s.appLockEnabled).toBe(false);
    expect(s.appLockMethod).toBeNull();
    expect(s.appLockBiometricAlso).toBe(false);
    // The rescue is persisted, so the next boot starts clean too.
    const writes = mockSetSetting.mock.calls.map((c) => [c[1], c[2]]);
    expect(writes).toContainEqual(['app_lock_enabled', '0']);
    const deletes = mockDeleteSetting.mock.calls.map((c) => c[1]);
    expect(deletes).toContain('app_lock_method');
  });

  it('L-05: an enabled lock WITH its secret rows present stays enabled', async () => {
    mockSettings({
      app_lock_enabled: '1',
      app_lock_method: 'password',
      app_lock_password_salt: 'a'.repeat(32),
      app_lock_password_hash: 'v2$20000$abcdef',
    });
    await useSettingsStore.getState().hydrate();
    const s = useSettingsStore.getState();
    expect(s.appLockEnabled).toBe(true);
    expect(s.appLockMethod).toBe('password');
  });

  it('L-05: a HALF-written secret row (salt without hash) also fails open', async () => {
    mockSettings({
      app_lock_enabled: '1',
      app_lock_method: 'pattern',
      app_lock_pattern_salt: 'b'.repeat(32),
      // hash row missing
    });
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().appLockEnabled).toBe(false);
    expect(useSettingsStore.getState().appLockMethod).toBeNull();
  });

  it('L-08: 5 wrong attempts PERSIST the cooldown and a re-hydrate restores it', async () => {
    for (let i = 0; i < 5; i += 1) {
      useSettingsStore.getState().registerAppLockFailure();
    }
    // Let the fire-and-forget persist land.
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    const saved: Record<string, string> = {};
    mockSetSetting.mock.calls.forEach((c) => {
      saved[c[1]] = c[2];
    });
    expect(saved.app_lock_lock_until).toBeDefined();
    expect(Number(saved.app_lock_lock_until)).toBeGreaterThan(Date.now());
    // Simulate the process restart: hydrate reads back what was persisted.
    mockSettings(saved);
    await useSettingsStore.getState().hydrate();
    const s = useSettingsStore.getState();
    expect(s.appLockLockUntil).toBeGreaterThan(Date.now());
    expect(s.appLockFails).toBeGreaterThanOrEqual(0);
  });

  it('L-08: a STALE persisted deadline hydrates as served (0)', async () => {
    mockSettings({
      app_lock_fails: '3',
      app_lock_lock_until: String(Date.now() - 1_000),
    });
    await useSettingsStore.getState().hydrate();
    const s = useSettingsStore.getState();
    expect(s.appLockLockUntil).toBe(0);
    // the mid-run counter is kept: a restart must not hand out fresh tries
    expect(s.appLockFails).toBe(3);
  });

  it('L-08: a persisted mid-run counter (no cooldown) survives a restart, clamped below the cap', async () => {
    mockSettings({ app_lock_fails: '4', app_lock_lock_until: '0' });
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().appLockFails).toBe(4);
    mockSettings({ app_lock_fails: '99', app_lock_lock_until: '0' });
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().appLockFails).toBe(4);
  });

  it('L-08 (hidden folder): the hidden-password lockout PERSISTS and a re-hydrate restores it', async () => {
    for (let i = 0; i < 5; i += 1) {
      useSettingsStore.getState().registerHiddenPwFailure();
    }
    // Let the fire-and-forget persist land.
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    const saved: Record<string, string> = {};
    mockSetSetting.mock.calls.forEach((c) => {
      saved[c[1]] = c[2];
    });
    expect(saved.hidden_pw_lock_until).toBeDefined();
    expect(Number(saved.hidden_pw_lock_until)).toBeGreaterThan(Date.now());
    // Simulate the process restart: hydrate reads back what was persisted.
    mockSettings(saved);
    await useSettingsStore.getState().hydrate();
    const s = useSettingsStore.getState();
    expect(s.hiddenPwLockUntil).toBeGreaterThan(Date.now());
    expect(s.hiddenPwFails).toBeGreaterThanOrEqual(0);
  });

  it('L-08 (hidden folder): a persisted mid-run counter survives a restart (kill-and-retry closed)', async () => {
    // 4 wrong hidden passwords, then the app is killed: the next launch must
    // NOT hand out 4 fresh tries.
    mockSettings({ hidden_pw_fails: '4', hidden_pw_lock_until: '0' });
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().hiddenPwFails).toBe(4);
    // One more wrong answer now engages the cooldown instead of a 5th try.
    const next = useSettingsStore.getState().registerHiddenPwFailure();
    expect(next.lockedUntil).toBeGreaterThan(Date.now());
    mockSettings({ hidden_pw_fails: '99', hidden_pw_lock_until: '0' });
    await useSettingsStore.getState().hydrate();
    expect(useSettingsStore.getState().hiddenPwFails).toBe(4); // clamped below the cap
  });

  it('L-08 (hidden folder): a stale persisted deadline hydrates as served, and a success clears the rows', async () => {
    mockSettings({
      hidden_pw_fails: '3',
      hidden_pw_lock_until: String(Date.now() - 1_000),
    });
    await useSettingsStore.getState().hydrate();
    const s = useSettingsStore.getState();
    expect(s.hiddenPwLockUntil).toBe(0);
    expect(s.hiddenPwFails).toBe(3);
    useSettingsStore.getState().resetHiddenPwFailures();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    const saved: Record<string, string> = {};
    mockSetSetting.mock.calls.forEach((c) => {
      saved[c[1]] = c[2];
    });
    expect(saved.hidden_pw_fails).toBe('0');
    expect(saved.hidden_pw_lock_until).toBe('0');
  });

  it('L-08 (hidden folder): setting or clearing the password wipes the persisted lockout', async () => {
    for (let i = 0; i < 5; i += 1) {
      useSettingsStore.getState().registerHiddenPwFailure();
    }
    await useSettingsStore.getState().setHiddenPassword('fresh-secret');
    let s = useSettingsStore.getState();
    expect(s.hiddenPwFails).toBe(0);
    expect(s.hiddenPwLockUntil).toBe(0);
    expect(s.hiddenPwLevel).toBe(0);
    for (let i = 0; i < 5; i += 1) {
      useSettingsStore.getState().registerHiddenPwFailure();
    }
    await useSettingsStore.getState().clearHiddenPassword();
    s = useSettingsStore.getState();
    expect(s.hiddenPwFails).toBe(0);
    expect(s.hiddenPwLockUntil).toBe(0);
    expect(s.hiddenPwLevel).toBe(0);
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    const saved: Record<string, string> = {};
    mockSetSetting.mock.calls.forEach((c) => {
      saved[c[1]] = c[2];
    });
    expect(saved.hidden_pw_fails).toBe('0');
    expect(saved.hidden_pw_lock_until).toBe('0');
  });

  it('L-06: enableAppLock purges the OTHER methods’ secret rows', async () => {
    await useSettingsStore.getState().setAppLockPin('2468');
    await useSettingsStore.getState().setAppLockPassword('password123');
    // Both pin + password rows exist; enabling PASSWORD must wipe the pin.
    await useSettingsStore.getState().enableAppLock('password', false);
    const s = useSettingsStore.getState();
    expect(s.appLockPasswordHash).toMatch(/^v2\$/);
    expect(s.appLockPinSalt).toBeNull();
    expect(s.appLockPinHash).toBeNull();
    const deletes = mockDeleteSetting.mock.calls.map((c) => c[1]);
    expect(deletes).toContain('app_lock_pin_salt');
    expect(deletes).toContain('app_lock_pin_hash');
    // The ACTIVE method's rows are untouched.
    expect(deletes).not.toContain('app_lock_password_salt');
    expect(deletes).not.toContain('app_lock_password_hash');
  });

  it('L-06: purgeInactiveAppLockSecrets — a cancelled fresh activation wipes EVERYTHING', async () => {
    // The sheet saved the secret, the user cancelled at the biometric step
    // (the lock is still off) → nothing may linger in SQLite.
    await useSettingsStore.getState().setAppLockPassword('password123');
    await useSettingsStore.getState().purgeInactiveAppLockSecrets();
    const s = useSettingsStore.getState();
    expect(s.appLockPasswordSalt).toBeNull();
    expect(s.appLockPasswordHash).toBeNull();
    const deletes = mockDeleteSetting.mock.calls.map((c) => c[1]);
    expect(deletes).toContain('app_lock_password_salt');
    expect(deletes).toContain('app_lock_password_hash');
  });

  it('L-06: purgeInactiveAppLockSecrets — a cancelled SWITCH keeps the active secret', async () => {
    await useSettingsStore.getState().setAppLockPin('1357');
    await useSettingsStore.getState().enableAppLock('pin', false);
    // The user starts switching to a pattern, the sheet saves the pattern,
    // then they cancel: the pattern row goes, the pin row STAYS.
    await useSettingsStore.getState().setAppLockPattern([0, 4, 8, 5]);
    await useSettingsStore.getState().purgeInactiveAppLockSecrets();
    const s = useSettingsStore.getState();
    expect(s.appLockPinHash).toMatch(/^pin1\$/);
    expect(s.appLockPatternSalt).toBeNull();
    expect(s.appLockPatternHash).toBeNull();
  });
});
