import { openTestDb } from './helpers/sqliteDriver';
import { runMigrations } from '../data/migrations';
import { SETTINGS_KEYS, getSetting, setSetting } from '../data/settingsRepo';

let mockDb: Awaited<ReturnType<typeof openTestDb>>;
jest.mock('../data/db', () => ({ openDatabase: async () => mockDb }));

import { useLibraryStore } from '../state/libraryStore';
import { useDecoyStore } from '../state/decoyStore';
import { useSettingsStore } from '../state/settingsStore';
import { enterDecoySession, leaveDecoySession } from '../services/decoySession';
import { setDecoyPin, verifyDecoyPin, hasDecoyPin } from '../services/decoyPin';
import { evaluatePinUnlock } from '../services/decoyUnlock';
import { hashAppPinAsync } from '../services/appPin';

async function seed(): Promise<void> {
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
  await ins('appOnly', 'private', 0, 1);
  await ins('hidden', 'private', 1, 0);
  await mockDb.runAsync(
    `INSERT INTO comments (video_id, body, created_at, updated_at) VALUES ('pub','n1',1,1),('appOnly','secret',1,1)`,
  );
}

const ids = () => [...useLibraryStore.getState().videos.keys()].sort();

describe('decoy session end to end on real SQLite', () => {
  beforeEach(async () => {
    mockDb = await openTestDb();
    await runMigrations(mockDb);
    await seed();
    useDecoyStore.getState().setActive(false);
  });

  it('real session sees everything; decoy hides private rows and their note counts; leaving restores', async () => {
    await useLibraryStore.getState().hydrate();
    expect(ids()).toEqual(['appOnly', 'hidden', 'pub']);
    expect(useLibraryStore.getState().commentCounts.appOnly).toBe(1);

    await enterDecoySession();
    expect(ids()).toEqual(['pub']);
    expect(useLibraryStore.getState().commentCounts).toEqual({ pub: 1 });

    // a gallery sync result during the decoy session must not re-introduce them
    const all = (await mockDb.getAllAsync('SELECT * FROM videos')) as never[];
    expect(all).toHaveLength(3); // nothing was deleted from the DB
    await leaveDecoySession();
    expect(ids()).toEqual(['appOnly', 'hidden', 'pub']);
    expect(useLibraryStore.getState().commentCounts.appOnly).toBe(1);
    expect(useDecoyStore.getState().active).toBe(false);
  });

  it('applySyncResult is filtered in a decoy session', async () => {
    await useLibraryStore.getState().hydrate();
    const full = [...useLibraryStore.getState().videos.values()];
    await enterDecoySession();
    useLibraryStore.getState().applySyncResult({ videos: full, folders: [] });
    expect(ids()).toEqual(['pub']);
  });

  it('leaving a session that is not decoy is a no-op', async () => {
    await useLibraryStore.getState().hydrate();
    await leaveDecoySession();
    expect(ids()).toEqual(['appOnly', 'hidden', 'pub']);
  });
});

describe('decoy PIN lifecycle with the app lock', () => {
  beforeEach(async () => {
    mockDb = await openTestDb();
    await runMigrations(mockDb);
  });

  it('disabling the lock wipes the decoy PIN; switching to another method wipes it; PIN keeps it', async () => {
    const real = await hashAppPinAsync('1111');
    await setSetting(mockDb, SETTINGS_KEYS.appLockPinSalt, real.salt);
    await setSetting(mockDb, SETTINGS_KEYS.appLockPinHash, real.hash);
    useSettingsStore.setState({
      appLockEnabled: true,
      appLockMethod: 'pin',
      appLockPinSalt: real.salt,
      appLockPinHash: real.hash,
    });
    const ctx = {
      lockMethod: 'pin',
      verifyRealPin: (p: string) => useSettingsStore.getState().verifyAppLockPin(p),
    };
    expect(await setDecoyPin('1111', ctx)).toBe('same-as-real'); // real verifier is the live one
    expect(await setDecoyPin('2222', ctx)).toBe('ok');
    expect(await verifyDecoyPin('2222')).toBe(true);

    await useSettingsStore.getState().enableAppLock('pin', false);
    expect(await hasDecoyPin()).toBe(true); // PIN -> PIN keeps it

    await useSettingsStore.getState().enableAppLock('password', false);
    expect(await hasDecoyPin()).toBe(false);

    await setDecoyPin('2222', ctx);
    await useSettingsStore.getState().disableAppLock();
    expect(await hasDecoyPin()).toBe(false);
    expect(await getSetting(mockDb, SETTINGS_KEYS.decoyPinHash)).toBeNull();
  });

  it('an existing real PIN (migration: no decoy rows at all) keeps verifying exactly as before', async () => {
    const real = await hashAppPinAsync('4321');
    useSettingsStore.setState({ appLockPinSalt: real.salt, appLockPinHash: real.hash });
    expect(await useSettingsStore.getState().verifyAppLockPin('4321')).toBe(true);
    expect(await useSettingsStore.getState().verifyAppLockPin('4322')).toBe(false);
    expect(await hasDecoyPin()).toBe(false);
    expect(await verifyDecoyPin('4321')).toBe(false); // no decoy configured: never unlocks
  });
});

describe('lock-screen PIN decisions', () => {
  beforeEach(async () => {
    mockDb = await openTestDb();
    await runMigrations(mockDb);
    const real = await hashAppPinAsync('1111');
    useSettingsStore.setState({
      appLockEnabled: true,
      appLockMethod: 'pin',
      appLockPinSalt: real.salt,
      appLockPinHash: real.hash,
    });
  });
  const verifyReal = (p: string) => useSettingsStore.getState().verifyAppLockPin(p);

  it('without a decoy: real unlocks, anything else fails (old behaviour)', async () => {
    expect(await evaluatePinUnlock('1111', verifyReal)).toBe('real');
    expect(await evaluatePinUnlock('2222', verifyReal)).toBe('fail');
  });

  it('with a decoy: real -> real, decoy -> decoy, wrong -> fail', async () => {
    await setDecoyPin('2222', { lockMethod: 'pin', verifyRealPin: verifyReal });
    expect(await evaluatePinUnlock('1111', verifyReal)).toBe('real');
    expect(await evaluatePinUnlock('2222', verifyReal)).toBe('decoy');
    expect(await evaluatePinUnlock('3333', verifyReal)).toBe('fail');
  });

  it('a decoy that was removed no longer unlocks', async () => {
    await setDecoyPin('2222', { lockMethod: 'pin', verifyRealPin: verifyReal });
    await useSettingsStore.getState().disableAppLock();
    expect(await evaluatePinUnlock('2222', verifyReal)).toBe('fail');
  });
});
