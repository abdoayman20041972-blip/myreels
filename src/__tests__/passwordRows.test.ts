/**
 * 8.0.0 — password rows: device-measured round count and the SAFE migration
 * (old row kept until the new one is written, read back and proven).
 * Real @noble PBKDF2 with tiny round counts; the settings table is a Map.
 */
let mockDesired = 2000;
const mockStore = new Map<string, string>();
let mockFailWriteOf: string | null = null;
let mockCorruptReadOf: string | null = null;
const mockWrites: string[] = [];

jest.mock('../services/kdfCost', () => ({ desiredIterations: jest.fn(async () => mockDesired) }));
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({})) }));
jest.mock('../data/settingsRepo', () => ({
  getSetting: jest.fn(async (_db: unknown, key: string) => {
    const v = mockStore.get(key) ?? null;
    return v !== null && mockCorruptReadOf === key && v.startsWith('v2$') && mockWrites.includes(key) ? `${v}x` : v;
  }),
  setSetting: jest.fn(async (_db: unknown, key: string, value: string) => {
    if (mockFailWriteOf === key && value !== mockStore.get(`${key}#old`)) {
      throw new Error('disk full');
    }
    mockWrites.push(key);
    mockStore.set(key, value);
  }),
  SETTINGS_KEYS: {},
}));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

import { runKdf, hashPasswordLegacy } from '../services/hiddenFolder';
import {
  hashPasswordRow,
  resetPasswordRowsForTests,
  upgradeRowInBackground,
  verifyPasswordRow,
  withPasswordRowLock,
} from '../services/passwordRows';
import { appendErrorLog } from '../ui/errorLog';

const SALT = 'abcdef0123456789abcdef0123456789';
const KEY = 'test.pwHash';
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const v2 = async (pw: string, rounds: number, salt = SALT) =>
  `v2$${rounds}$${salt}$${hex(await runKdf(pw, salt, rounds))}`;

beforeEach(() => {
  mockDesired = 2000;
  mockStore.clear();
  mockFailWriteOf = null;
  mockCorruptReadOf = null;
  mockWrites.length = 0;
  resetPasswordRowsForTests();
  (appendErrorLog as jest.Mock).mockClear();
});

/** Runs verify + upgrade the way a store does. */
async function run(pw: string, hash: string, opts: { current?: string | null; applied?: string[] } = {}) {
  mockStore.set(KEY, hash);
  const result = await verifyPasswordRow(pw, SALT, hash);
  const applied = opts.applied ?? [];
  const did = await upgradeRowInBackground(result, pw, SALT, hash, {
    key: KEY,
    current: () => (opts.current === undefined ? hash : opts.current),
    apply: (row) => {
      applied.push(row.hash);
    },
  });
  return { result, did, applied };
}

describe('hashPasswordRow', () => {
  it('uses this phone\'s round count and keeps an explicit salt', async () => {
    mockDesired = 3000;
    const row = await hashPasswordRow('secret123', SALT);
    expect(row.salt).toBe(SALT);
    expect(row.hash).toBe(await v2('secret123', 3000));
  });
  it('makes a random 32-hex salt when none is given', async () => {
    expect((await hashPasswordRow('secret123')).salt).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('verifyPasswordRow', () => {
  it('a wrong password never verifies and never offers a rewrite', async () => {
    const hash = await v2('right-pass', 200);
    const r = await verifyPasswordRow('wrong-pass', SALT, hash);
    expect(r).toEqual({ ok: false });
  });
  it('a malformed v2 row is a plain failure, not a crash', async () => {
    for (const bad of ['v2$abc$s$h', 'v2$0$s$h', 'v2$10$s', 'v2$-5$s$h']) {
      expect((await verifyPasswordRow('x', SALT, bad)).ok).toBe(false);
    }
  });
  it('a row at the right count is left alone (no write)', async () => {
    const hash = await v2('right-pass', 2000);
    const { did, applied } = await run('right-pass', hash);
    expect(did).toBe(false);
    expect(applied).toEqual([]);
    expect(mockWrites).toEqual([]);
  });
});

describe('safe migration', () => {
  it('a row far below this phone\'s count is raised: written, proven, applied; old password still works', async () => {
    const hash = await v2('right-pass', 200);
    const { did, applied } = await run('right-pass', hash);
    expect(did).toBe(true);
    const stored = mockStore.get(KEY) as string;
    expect(stored.startsWith(`v2$2000$${SALT}$`)).toBe(true);
    expect(applied).toEqual([stored]);
    expect((await verifyPasswordRow('right-pass', SALT, stored)).ok).toBe(true);
    expect((await verifyPasswordRow('wrong-pass', SALT, stored)).ok).toBe(false);
  });

  it('a row far heavier than this phone can afford (the old 100k case) is lowered', async () => {
    mockDesired = 200;
    const hash = await v2('right-pass', 1000);
    const { did } = await run('right-pass', hash);
    expect(did).toBe(true);
    expect((mockStore.get(KEY) as string).startsWith(`v2$200$${SALT}$`)).toBe(true);
  });

  it('a legacy SHA-256 row becomes a v2 row with the SAME salt', async () => {
    const legacy = await hashPasswordLegacy('right-pass', SALT);
    const { did, applied } = await run('right-pass', legacy);
    expect(did).toBe(true);
    expect((mockStore.get(KEY) as string).startsWith(`v2$2000$${SALT}$`)).toBe(true);
    expect(applied).toHaveLength(1);
    expect((await verifyPasswordRow('right-pass', SALT, applied[0])).ok).toBe(true);
  });

  it('a wrong password against an old row never writes anything', async () => {
    const hash = await v2('right-pass', 200);
    const { did } = await run('wrong-pass', hash);
    expect(did).toBe(false);
    expect(mockStore.get(KEY)).toBe(hash);
    expect(mockWrites).toEqual([]);
  });

  it('a failing write keeps the old row, applies nothing, logs, and is not retried this session', async () => {
    const hash = await v2('right-pass', 200);
    mockStore.set(`${KEY}#old`, hash);
    mockFailWriteOf = KEY;
    const first = await run('right-pass', hash);
    expect(first.did).toBe(false);
    expect(first.applied).toEqual([]);
    expect(mockStore.get(KEY)).toBe(hash);
    expect((appendErrorLog as jest.Mock).mock.calls.length).toBe(1);
    mockFailWriteOf = null;
    const second = await run('right-pass', hash);
    expect(second.did).toBe(false); // skipped: one failure per session is enough
    expect(mockStore.get(KEY)).toBe(hash);
  });

  it('a new row that does not read back is replaced by the old one again', async () => {
    const hash = await v2('right-pass', 200);
    mockCorruptReadOf = KEY;
    const { did, applied } = await run('right-pass', hash);
    expect(did).toBe(false);
    expect(applied).toEqual([]);
    expect(mockStore.get(KEY)).toBe(hash); // restored
  });

  it('the password was changed while the new row was being ground: nothing is written', async () => {
    const hash = await v2('right-pass', 200);
    const { did, applied } = await run('right-pass', hash, { current: 'v2$5$other$row' });
    expect(did).toBe(false);
    expect(applied).toEqual([]);
    expect(mockWrites).toEqual([]);
    expect(mockStore.get(KEY)).toBe(hash);
  });

  it('the stored setting is no longer the verified row: nothing is written', async () => {
    const hash = await v2('right-pass', 200);
    mockStore.set(KEY, 'something-else');
    const result = await verifyPasswordRow('right-pass', SALT, hash);
    const did = await upgradeRowInBackground(result, 'right-pass', SALT, hash, {
      key: KEY,
      current: () => hash,
      apply: () => undefined,
    });
    expect(did).toBe(false);
    expect(mockStore.get(KEY)).toBe('something-else');
  });
});

describe('row lock', () => {
  it('runs writers one at a time, in order, and survives a failing one', async () => {
    const order: string[] = [];
    const slow = withPasswordRowLock(async () => {
      await new Promise((r) => setTimeout(r, 30));
      order.push('a');
    });
    const failing = withPasswordRowLock(async () => {
      order.push('b');
      throw new Error('x');
    });
    const last = withPasswordRowLock(async () => {
      order.push('c');
    });
    await expect(failing).rejects.toThrow('x');
    await Promise.all([slow, last]);
    expect(order).toEqual(['a', 'b', 'c']);
  });
});
