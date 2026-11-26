import { openTestDb } from './helpers/sqliteDriver';
import { runMigrations } from '../data/migrations';
import { SETTINGS_KEYS, getSetting } from '../data/settingsRepo';

let mockDb: Awaited<ReturnType<typeof openTestDb>>;
jest.mock('../data/db', () => ({ openDatabase: async () => mockDb }));

import { setDecoyPin, getDecoyKind } from '../services/decoyPin';
import { saveOwnDecoySecret, verifyOwnDecoySecret } from '../services/decoySelf';

describe('decoy-session settings (decoySelf)', () => {
  beforeEach(async () => {
    mockDb = await openTestDb();
    await runMigrations(mockDb);
    await setDecoyPin('2222', { lockMethod: 'pin', verifyRealPin: async (p) => p === '1111' });
  });

  it('verifies only the decoy secret, never the real one', async () => {
    expect(await verifyOwnDecoySecret('pin', '2222')).toBe(true);
    expect(await verifyOwnDecoySecret('pin', '1111')).toBe(false);
  });

  it('changes the decoy secret; the old one stops working', async () => {
    expect(await saveOwnDecoySecret('pin', '3333')).toBe('ok');
    expect(await verifyOwnDecoySecret('pin', '3333')).toBe(true);
    expect(await verifyOwnDecoySecret('pin', '2222')).toBe(false);
    expect(await getDecoyKind()).toBe('pin');
  });

  it('gives no real-secret oracle: any well-formed secret is accepted, with no real lookup', async () => {
    // 1111 is the "real" PIN of this fixture; the decoy session cannot tell.
    expect(await saveOwnDecoySecret('pin', '1111')).toBe('ok');
    expect(await saveOwnDecoySecret('pin', '12')).toBe('bad-format');
  });

  it('never touches the real lock settings rows', async () => {
    const before = await getSetting(mockDb, SETTINGS_KEYS.appLockMethod);
    await saveOwnDecoySecret('pin', '4444');
    expect(await getSetting(mockDb, SETTINGS_KEYS.appLockMethod)).toBe(before);
  });
});
