/**
 * v6.5 — the app-lock PIN's OWN hash scheme (services/appPin).
 *
 * The jest.setup mock runs a REAL SHA-256 via node:crypto, so the pin1$
 * rows here are byte-identical to what a device stores — the tests pin the FORMAT,
 * the fast path, and the two legacy migration paths (v2$ PBKDF2 and the
 * v2.1 plain hex row) that upgrade to pin1$ after one successful verify.
 */
import { createHash } from 'crypto';

let mockSettings: Record<string, string> = {};
let mockSettingsThrow = false;
jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => {
    if (mockSettingsThrow) {
      throw new Error('db down');
    }
    return {};
  }),
}));
jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: {
    appLockPinHash: 'app_lock_pin_hash',
    appLockPatternHash: 'app_lock_pattern_hash',
    decoyPinHash: 'decoy_pin_hash',
    hiddenPwHash: 'hidden_pw_hash',
    appLockPasswordHash: 'app_lock_password_hash',
  },
  getSetting: jest.fn(async (_db: unknown, key: string) => mockSettings[key] ?? null),
}));

import { hashAppPinAsync, isPin1Row, verifyAppPinAsync } from '../services/appPin';

const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
import { hashPasswordV2 } from '../services/hiddenFolder';

describe('pin1$ rows (v6.5)', () => {
  it('hashes a 4-digit PIN into the pin1$ format', async () => {
    const { salt, hash } = await hashAppPinAsync('1234');
    expect(salt).toMatch(/^[0-9a-f]{32}$/);
    expect(hash).toBe(`pin1$${salt}$${sha(`${salt}:1234`)}`);
    expect(isPin1Row(hash)).toBe(true);
  });

  it('the fast path verifies instantly and needs no upgrade', async () => {
    const { salt, hash } = await hashAppPinAsync('9876');
    const result = await verifyAppPinAsync('9876', salt, hash);
    expect(result).toEqual({ ok: true });
    const wrong = await verifyAppPinAsync('0000', salt, hash);
    expect(wrong).toEqual({ ok: false });
  });

  it('a malformed pin1$ row simply fails', async () => {
    const result = await verifyAppPinAsync('1234', 'aa', 'pin1$broken');
    expect(result).toEqual({ ok: false });
  });
});

describe('legacy v2$ rows upgrade to pin1$ (v6.5)', () => {
  it('a correct PIN verifies once and hands back the pin1$ upgrade', async () => {
    // One real PBKDF2 row at a TINY iteration count (fast in tests).
    const row = hashPasswordV2('4321', 'deadbeef', 3);
    expect(isPin1Row(row)).toBe(false);
    const result = await verifyAppPinAsync('4321', 'deadbeef', row);
    expect(result.ok).toBe(true);
    expect(result.upgrade).toBeDefined();
    expect(isPin1Row(result.upgrade!.hash)).toBe(true);
    // The upgraded row itself verifies.
    const again = await verifyAppPinAsync('4321', result.upgrade!.salt, result.upgrade!.hash);
    expect(again).toEqual({ ok: true });
  });

  it('a wrong PIN against a v2$ row fails with NO upgrade', async () => {
    const row = hashPasswordV2('4321', 'deadbeef', 3);
    const result = await verifyAppPinAsync('1111', 'deadbeef', row);
    expect(result).toEqual({ ok: false });
  });
});

describe('legacy plain-SHA rows upgrade to pin1$ (v6.5)', () => {
  it('a correct legacy verify upgrades; a wrong one fails', async () => {
    // The v2.1 format was a single salted SHA-256 hex.
    const legacyHash = sha('cafecafe:2468');
    const ok = await verifyAppPinAsync('2468', 'cafecafe', legacyHash);
    expect(ok.ok).toBe(true);
    expect(isPin1Row(ok.upgrade!.hash)).toBe(true);
    const bad = await verifyAppPinAsync('0000', 'cafecafe', legacyHash);
    expect(bad).toEqual({ ok: false });
  });
});

describe('pin2$ Keystore-pepper rows', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const SecureStore = require('expo-secure-store');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { isPin2Row, resetPepperCacheForTests } = require('../services/appPin');
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    mockSettings = {};
    mockSettingsThrow = false;
    resetPepperCacheForTests();
    SecureStore.getItemAsync.mockImplementation(async (k: string) => store.get(k) ?? null);
    SecureStore.setItemAsync.mockImplementation(async (k: string, v: string) => {
      store.set(k, v);
    });
  });

  afterEach(() => {
    SecureStore.getItemAsync.mockImplementation(async () => null);
    SecureStore.setItemAsync.mockImplementation(async () => undefined);
    resetPepperCacheForTests();
  });

  it('hashes into pin2$ bound to the pepper, which is not in the row', async () => {
    const { salt, hash } = await hashAppPinAsync('1234');
    expect(isPin2Row(hash)).toBe(true);
    const pepper = [...store.values()][0];
    expect(pepper).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(`pin2$${salt}$${sha(`${pepper}:${salt}:1234`)}`);
    expect(await verifyAppPinAsync('1234', salt, hash)).toEqual({ ok: true });
    expect(await verifyAppPinAsync('1235', salt, hash)).toEqual({ ok: false });
  });

  it('a pin1$ row verifies and migrates to pin2$', async () => {
    const row = `pin1$aa$${sha('aa:4321')}`;
    const r = await verifyAppPinAsync('4321', 'aa', row);
    expect(r.ok).toBe(true);
    expect(isPin2Row(r.upgrade!.hash)).toBe(true);
    expect((await verifyAppPinAsync('0000', 'aa', row)).ok).toBe(false);
  });

  it('without the pepper a pin2$ row cannot verify (a stolen DB is useless)', async () => {
    const { salt, hash } = await hashAppPinAsync('1234');
    mockSettings.app_lock_pin_hash = hash;
    store.clear();
    resetPepperCacheForTests();
    SecureStore.getItemAsync.mockImplementation(async () => null);
    await expect(verifyAppPinAsync('1234', salt, hash)).rejects.toThrow('pepper unavailable');
  });

  it('8.0.0 F6: a missing pepper is NEVER replaced while a pin2$ row exists', async () => {
    mockSettings.decoy_pin_hash = 'pin2$aa$bb';
    const { hash } = await hashAppPinAsync('1234');
    expect(hash.startsWith('pin1$')).toBe(true); // fallback, no new pepper
    expect(store.size).toBe(0);
  });

  it('8.0.0 F6: finds the pepper on a later re-read instead of replacing it', async () => {
    mockSettings.app_lock_pin_hash = 'pin2$aa$bb';
    const pepper = 'ab'.repeat(32);
    let calls = 0;
    SecureStore.getItemAsync.mockImplementation(async () => (++calls >= 3 ? pepper : null));
    const { hash } = await hashAppPinAsync('1234');
    expect(hash.startsWith('pin2$')).toBe(true);
    expect(store.size).toBe(0);
  });

  it('8.0.0 F6: unreadable settings fail closed (no new pepper)', async () => {
    mockSettingsThrow = true;
    const { hash } = await hashAppPinAsync('1234');
    expect(hash.startsWith('pin1$')).toBe(true);
    expect(store.size).toBe(0);
  });

  it('8.0.0 F6: with no pin2$ row a first pepper is still created', async () => {
    mockSettings.app_lock_pin_hash = `pin1$aa$${'0'.repeat(64)}`;
    const { hash } = await hashAppPinAsync('1234');
    expect(hash.startsWith('pin2$')).toBe(true);
    expect(store.size).toBe(1);
  });

  it('8.0.0 S1: a v3$ password row (hidden folder / app lock / decoy) blocks a replacement pepper too', async () => {
    for (const key of ['hidden_pw_hash', 'app_lock_password_hash', 'decoy_pin_hash']) {
      mockSettings = { [key]: 'v3$20000$aa$bb' };
      store.clear();
      resetPepperCacheForTests();
      const { hash } = await hashAppPinAsync('1234');
      expect(hash.startsWith('pin1$')).toBe(true); // fallback, no new pepper
      expect(store.size).toBe(0);
    }
  });

  it('8.0.0 S1: a v2$ password row alone does not block the first pepper', async () => {
    mockSettings = { hidden_pw_hash: 'v2$20000$aa$bb', app_lock_password_hash: 'v2$20000$aa$bb' };
    const { hash } = await hashAppPinAsync('1234');
    expect(hash.startsWith('pin2$')).toBe(true);
    expect(store.size).toBe(1);
  });

  it('H3: each slot is checked on its own: a pin2$ row only in the pattern or decoy slot still blocks a new pepper', async () => {
    for (const key of ['app_lock_pattern_hash', 'decoy_pin_hash', 'app_lock_pin_hash']) {
      mockSettings = { [key]: 'pin2$aa$bb' };
      store.clear();
      resetPepperCacheForTests();
      await hashAppPinAsync('1234');
      expect(store.size).toBe(0);
    }
  });

  it('H3: a failed pepper lookup is not cached: the next call finds the pepper once the Keystore answers', async () => {
    mockSettings.decoy_pin_hash = 'pin2$aa$bb';
    const first = await hashAppPinAsync('1234');
    expect(first.hash.startsWith('pin1$')).toBe(true);
    const pepper = 'cd'.repeat(32);
    SecureStore.getItemAsync.mockImplementation(async () => pepper);
    const second = await hashAppPinAsync('1234');
    expect(second.hash.startsWith('pin2$')).toBe(true);
  });
});
