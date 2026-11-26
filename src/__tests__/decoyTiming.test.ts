import { openTestDb } from './helpers/sqliteDriver';
import { runMigrations } from '../data/migrations';

let mockDb: Awaited<ReturnType<typeof openTestDb>>;
jest.mock('../data/db', () => ({ openDatabase: async () => mockDb }));

const counts = { hash: 0, verify: 0 };
jest.mock('../services/appPin', () => {
  const actual = jest.requireActual('../services/appPin');
  return {
    ...actual,
    hashAppPinAsync: (...a: unknown[]) => {
      counts.hash += 1;
      return actual.hashAppPinAsync(...a);
    },
    verifyAppPinAsync: (...a: unknown[]) => {
      counts.verify += 1;
      return actual.verifyAppPinAsync(...a);
    },
  };
});

import { resetDecoyDummiesForTests, setDecoySecret, clearDecoyPin } from '../services/decoyPin';
import { evaluatePinUnlock } from '../services/decoyUnlock';

const real = async (p: string) => p === '1111';

describe('unlock cost is the same with and without a decoy', () => {
  beforeEach(async () => {
    mockDb = await openTestDb();
    await runMigrations(mockDb);
    resetDecoyDummiesForTests();
  });

  async function perAttempt(pin: string): Promise<{ hash: number; verify: number }> {
    counts.hash = 0;
    counts.verify = 0;
    await evaluatePinUnlock(pin, real);
    return { ...counts };
  }

  it('no decoy: one decoy-shaped verify, no per-attempt hashing (dummy row is cached)', async () => {
    await evaluatePinUnlock('0000', real); // warms the cached dummy row
    for (const pin of ['1111', '5555']) {
      expect(await perAttempt(pin)).toEqual({ hash: 0, verify: 1 });
    }
  });

  it('with a decoy: the same one verify for real, decoy and wrong', async () => {
    await setDecoySecret('pin', '2222', { lockMethod: 'pin', verifyReal: real });
    for (const pin of ['1111', '2222', '5555']) {
      expect(await perAttempt(pin)).toEqual({ hash: 0, verify: 1 });
    }
    await clearDecoyPin();
    await evaluatePinUnlock('0000', real);
    expect(await perAttempt('5555')).toEqual({ hash: 0, verify: 1 });
  });
});
