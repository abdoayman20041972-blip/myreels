const mockRows = new Map<string, string>();
jest.mock('../data/db', () => ({ openDatabase: async () => ({}) }));
jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: { facadeKey: 'facade_key' },
  getSetting: async (_db: unknown, k: string) => mockRows.get(k) ?? null,
  setSetting: async (_db: unknown, k: string, v: string) => {
    mockRows.set(k, v);
  },
}));
const mockEval = jest.fn();
jest.mock('../services/decoyUnlock', () => ({
  evaluatePasswordUnlock: (...a: unknown[]) => mockEval(...a),
}));
let mockSettings: Record<string, unknown> = {};
jest.mock('../state/settingsStore', () => ({
  useSettingsStore: { getState: () => mockSettings },
}));

import { facadeKeyShape } from '../domain/facadeKeyRules';
import {
  hasCustomFacadeKey,
  isFacadeKey,
  resetFacadeKey,
  resetFacadeKeyCache,
  setFacadeKey,
} from '../services/facadeKey';

beforeEach(() => {
  mockRows.clear();
  resetFacadeKeyCache();
  mockEval.mockReset();
  mockSettings = { appLockMethod: 'pin', verifyAppLockPassword: jest.fn() };
});

describe('facadeKeyShape', () => {
  it.each([
    ['123', 'ok'],
    ['12345', 'ok'],
    ['12345678', 'ok'],
    ['  777  ', 'ok'],
    ['12', 'length'],
    ['', 'format'],
    ['123456789', 'length'],
    ['1234', 'pin-length'],
    ['12a45', 'format'],
    ['١٢٣٤٥', 'format'],
    ['12 45', 'format'],
    ['-123', 'format'],
  ])('%s -> %s', (t, r) => {
    expect(facadeKeyShape(t)).toBe(r);
  });
});

describe('stored key', () => {
  it('default is 123 when nothing is stored', async () => {
    expect(await isFacadeKey('123')).toBe(true);
    expect(await isFacadeKey(' 123 ')).toBe(true);
    expect(await isFacadeKey('1234')).toBe(false);
    expect(await isFacadeKey('')).toBe(false);
    expect(await hasCustomFacadeKey()).toBe(false);
  });

  it('a custom key replaces 123 and is stored salted, never in plain', async () => {
    expect(await setFacadeKey('98765')).toBe('ok');
    expect(await isFacadeKey('98765')).toBe(true);
    expect(await isFacadeKey('123')).toBe(false);
    const row = mockRows.get('facade_key') as string;
    expect(row.startsWith('fk1$')).toBe(true);
    expect(row).not.toContain('98765');
    expect(await hasCustomFacadeKey()).toBe(true);
  });

  it('survives a cold start (cache dropped, row re-read)', async () => {
    await setFacadeKey('55555');
    resetFacadeKeyCache();
    expect(await isFacadeKey('55555')).toBe(true);
    expect(await isFacadeKey('123')).toBe(false);
  });

  it('same key twice gets different salts', async () => {
    await setFacadeKey('55555');
    const a = mockRows.get('facade_key');
    await setFacadeKey('55555');
    expect(mockRows.get('facade_key')).not.toBe(a);
  });

  it('restore brings 123 back', async () => {
    await setFacadeKey('55555');
    expect(await resetFacadeKey()).toBe(true);
    expect(await isFacadeKey('123')).toBe(true);
    expect(await isFacadeKey('55555')).toBe(false);
    expect(await hasCustomFacadeKey()).toBe(false);
  });

  it('rejects bad shapes and stores nothing', async () => {
    expect(await setFacadeKey('12')).toBe('length');
    expect(await setFacadeKey('1234')).toBe('pin-length');
    expect(await setFacadeKey('abc')).toBe('format');
    expect(mockRows.size).toBe(0);
  });

  it('a corrupt row never matches (and never throws)', async () => {
    mockRows.set('facade_key', 'garbage');
    expect(await isFacadeKey('123')).toBe(true); // not an fk1 row = default
    mockRows.set('facade_key', 'fk1$onlytwo');
    resetFacadeKeyCache();
    expect(await isFacadeKey('123')).toBe(false);
  });

  it('refuses a key equal to the real password lock secret', async () => {
    mockSettings = { appLockMethod: 'password', verifyAppLockPassword: jest.fn() };
    mockEval.mockResolvedValue('real');
    expect(await setFacadeKey('55555')).toBe('secret');
    expect(mockRows.size).toBe(0);
  });

  it('refuses a key equal to the decoy password', async () => {
    mockSettings = { appLockMethod: 'password', verifyAppLockPassword: jest.fn() };
    mockEval.mockResolvedValue('decoy');
    expect(await setFacadeKey('55555')).toBe('secret');
  });

  it('accepts when the password check says no match', async () => {
    mockSettings = { appLockMethod: 'password', verifyAppLockPassword: jest.fn() };
    mockEval.mockResolvedValue('fail');
    expect(await setFacadeKey('55555')).toBe('ok');
  });

  it('pin/pattern locks skip the password check', async () => {
    expect(await setFacadeKey('55555')).toBe('ok');
    expect(mockEval).not.toHaveBeenCalled();
  });
});
