import { openTestDb } from './helpers/sqliteDriver';
import { runMigrations } from '../data/migrations';
import { SETTINGS_KEYS, getSetting, setSetting } from '../data/settingsRepo';
import { getAllVideos } from '../data/videosRepo';
import { decideUnlock, visibleRows, checkDecoySetup } from '../domain/decoy';
import { hashAppPinAsync } from '../services/appPin';

let mockDb: Awaited<ReturnType<typeof openTestDb>>;
jest.mock('../data/db', () => ({ openDatabase: async () => mockDb }));

import { clearDecoyPin, hasDecoyPin, setDecoyPin, verifyDecoyPin } from '../services/decoyPin';

async function realPinVerifier(realPin: string): Promise<(p: string) => Promise<boolean>> {
  return async (p) => p === realPin;
}

describe('decoy PIN rules', () => {
  it('real PIN wins, decoy second, otherwise fail', () => {
    expect(decideUnlock({ realOk: true, decoyConfigured: true, decoyOk: true })).toBe('real');
    expect(decideUnlock({ realOk: false, decoyConfigured: true, decoyOk: true })).toBe('decoy');
    expect(decideUnlock({ realOk: false, decoyConfigured: false, decoyOk: true })).toBe('fail');
    expect(decideUnlock({ realOk: false, decoyConfigured: true, decoyOk: false })).toBe('fail');
  });
  it('setup rules', () => {
    expect(checkDecoySetup({ pin: '1234', lockMethod: 'password', equalsRealPin: false })).toBe(
      'needs-pin-lock',
    );
    expect(checkDecoySetup({ pin: '12a4', lockMethod: 'pin', equalsRealPin: false })).toBe(
      'bad-format',
    );
    expect(checkDecoySetup({ pin: '123', lockMethod: 'pin', equalsRealPin: false })).toBe(
      'bad-format',
    );
    expect(checkDecoySetup({ pin: '1234', lockMethod: 'pin', equalsRealPin: true })).toBe(
      'same-as-real',
    );
    expect(checkDecoySetup({ pin: '1234', lockMethod: 'pin', equalsRealPin: false })).toBe('ok');
  });
});

describe('decoy PIN storage (real SQLite)', () => {
  beforeEach(async () => {
    mockDb = await openTestDb();
    await runMigrations(mockDb);
  });

  it('set, verify, wrong PIN, clear', async () => {
    const ctx = { lockMethod: 'pin', verifyRealPin: await realPinVerifier('1111') };
    expect(await hasDecoyPin()).toBe(false);
    expect(await verifyDecoyPin('2222')).toBe(false); // nothing configured
    expect(await setDecoyPin('2222', ctx)).toBe('ok');
    expect(await hasDecoyPin()).toBe(true);
    expect(await verifyDecoyPin('2222')).toBe(true);
    expect(await verifyDecoyPin('2223')).toBe(false);
    expect(await verifyDecoyPin('1111')).toBe(false);
    await clearDecoyPin();
    expect(await hasDecoyPin()).toBe(false);
    expect(await verifyDecoyPin('2222')).toBe(false);
  });

  it('refuses the real PIN, bad format and non-PIN locks; stores nothing', async () => {
    const ctx = { lockMethod: 'pin', verifyRealPin: await realPinVerifier('1111') };
    expect(await setDecoyPin('1111', ctx)).toBe('same-as-real');
    expect(await setDecoyPin('12', ctx)).toBe('bad-format');
    expect(await setDecoyPin('2222', { ...ctx, lockMethod: 'pattern' })).toBe('needs-pin-lock');
    expect(await hasDecoyPin()).toBe(false);
  });

  it('never touches the real PIN rows and uses the same pin row format', async () => {
    const real = await hashAppPinAsync('1111');
    await setSetting(mockDb, SETTINGS_KEYS.appLockPinSalt, real.salt);
    await setSetting(mockDb, SETTINGS_KEYS.appLockPinHash, real.hash);
    await setDecoyPin('2222', { lockMethod: 'pin', verifyRealPin: async (p) => p === '1111' });
    expect(await getSetting(mockDb, SETTINGS_KEYS.appLockPinHash)).toBe(real.hash);
    const dh = (await getSetting(mockDb, SETTINGS_KEYS.decoyPinHash)) ?? '';
    expect(dh).toMatch(/^pin[12]\$[0-9a-f]+\$/);
  });

  it('a legacy-format decoy row (pin1$) still verifies', async () => {
    // jest.setup has no Keystore pepper, so hashAppPinAsync writes pin1$ here.
    const row = await hashAppPinAsync('3333');
    await setSetting(mockDb, SETTINGS_KEYS.decoyPinSalt, row.salt);
    await setSetting(mockDb, SETTINGS_KEYS.decoyPinHash, row.hash);
    expect(await verifyDecoyPin('3333')).toBe(true);
    expect(await verifyDecoyPin('3334')).toBe(false);
  });
});

describe('decoy session visibility over real rows', () => {
  it('hides app-only and hidden videos, keeps public and downloads', async () => {
    mockDb = await openTestDb();
    await runMigrations(mockDb);
    await mockDb.runAsync(
      `INSERT INTO folders (id, album_title, display_name, created_at) VALUES ('f','a','a',1)`,
    );
    const ins = (id: string, storage: string, hidden: number, priv: number) =>
      mockDb.runAsync(
        `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at, added_to_library_at, storage, is_hidden, is_private)
         VALUES (?, ?, ?, 'f', 1000, 1, 1, ?, ?, ?)`,
        [id, `file:///${id}.mp4`, `${id}.mp4`, storage, hidden, priv],
      );
    await ins('pub', 'gallery', 0, 0);
    await ins('dl', 'private', 0, 0);
    await ins('appOnly', 'private', 0, 1);
    await ins('hidden', 'private', 1, 0);
    await ins('hiddenAppOnly', 'private', 1, 1);
    const rows = await getAllVideos(mockDb);
    expect(
      visibleRows(rows, true)
        .map((r) => r.id)
        .sort(),
    ).toEqual(['dl', 'pub']);
    expect(visibleRows(rows, false)).toHaveLength(5);
    // the DB itself is untouched by the filter
    expect(await getAllVideos(mockDb)).toHaveLength(5);
  });
});
