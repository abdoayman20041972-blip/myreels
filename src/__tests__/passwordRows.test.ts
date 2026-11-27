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
let mockSetHook: ((key: string, value: string) => void) | null = null;

jest.mock('../services/kdfCost', () => ({ desiredIterations: jest.fn(async () => mockDesired) }));
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({})) }));
jest.mock('../data/settingsRepo', () => ({
  getSetting: jest.fn(async (_db: unknown, key: string) => {
    const v = mockStore.get(key) ?? null;
    return v !== null &&
      mockCorruptReadOf === key &&
      v.startsWith('v2$') &&
      mockWrites.includes(key)
      ? `${v}x`
      : v;
  }),
  setSetting: jest.fn(async (_db: unknown, key: string, value: string) => {
    mockSetHook?.(key, value);
    if (mockFailWriteOf === key && value !== mockStore.get(`${key}#old`)) {
      throw new Error('disk full');
    }
    mockWrites.push(key);
    mockStore.set(key, value);
  }),
  SETTINGS_KEYS: {},
}));
let mockPepper: string | null = null;
let mockPepperCalls = 0;
let mockPepperGoneAfter = Infinity;
jest.mock('../services/appPin', () => {
  class PepperUnavailableError extends Error {
    constructor() {
      super('app lock pepper unavailable');
      this.name = 'PepperUnavailableError';
    }
  }
  return {
    PepperUnavailableError,
    getPepper: jest.fn(async () => {
      mockPepperCalls += 1;
      return mockPepperCalls > mockPepperGoneAfter ? null : mockPepper;
    }),
  };
});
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
import { PepperUnavailableError } from '../services/appPin';

const SALT = 'abcdef0123456789abcdef0123456789';
const KEY = 'test.pwHash';
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const v2 = async (pw: string, rounds: number, salt = SALT) =>
  `v2$${rounds}$${salt}$${hex(await runKdf(pw, salt, rounds))}`;

beforeEach(() => {
  mockDesired = 2000;
  mockPepper = null;
  mockPepperCalls = 0;
  mockPepperGoneAfter = Infinity;
  mockStore.clear();
  mockFailWriteOf = null;
  mockCorruptReadOf = null;
  mockWrites.length = 0;
  mockSetHook = null;
  jest.restoreAllMocks();
  resetPasswordRowsForTests();
  (appendErrorLog as jest.Mock).mockClear();
});

/** Runs verify + upgrade the way a store does. */
async function run(
  pw: string,
  hash: string,
  opts: { current?: string | null; applied?: string[] } = {},
) {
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
  it("uses this phone's round count and keeps an explicit salt", async () => {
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
  it("a row far below this phone's count is raised: written, proven, applied; old password still works", async () => {
    const hash = await v2('right-pass', 200);
    const { did, applied } = await run('right-pass', hash);
    expect(did).toBe(true);
    const stored = mockStore.get(KEY) as string;
    expect(stored.startsWith(`v2$2000$${SALT}$`)).toBe(true);
    expect(applied).toEqual([stored]);
    expect((await verifyPasswordRow('right-pass', SALT, stored)).ok).toBe(true);
    expect((await verifyPasswordRow('wrong-pass', SALT, stored)).ok).toBe(false);
  });

  /** Makes the next verify look like it took `ms` (the real clock is too fast in tests). */
  function slowVerify(ms: number) {
    const spy = jest.spyOn(Date, 'now');
    spy.mockReturnValueOnce(1_000_000).mockReturnValueOnce(1_000_000 + ms);
  }

  it('a row far heavier than this phone can afford (the old 100k case) is lowered when its real verify was slow', async () => {
    mockDesired = 200;
    const hash = await v2('right-pass', 1000);
    mockStore.set(KEY, hash);
    slowVerify(1500);
    const result = await verifyPasswordRow('right-pass', SALT, hash);
    const did = await upgradeRowInBackground(result, 'right-pass', SALT, hash, {
      key: KEY,
      current: () => hash,
      apply: () => undefined,
    });
    expect(did).toBe(true);
    expect((mockStore.get(KEY) as string).startsWith(`v2$200$${SALT}$`)).toBe(true);
  });

  it('F2: a noisy (low) probe never weakens a strong row that verifies fast', async () => {
    mockDesired = 200; // the probe said "weak phone"
    const hash = await v2('right-pass', 1000);
    const { did } = await run('right-pass', hash);
    expect(did).toBe(false);
    expect(mockWrites).toEqual([]);
    expect(mockStore.get(KEY)).toBe(hash);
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

const PEPPER = 'ab'.repeat(32);
const v3 = async (pw: string, rounds: number, pepper = PEPPER, salt = SALT) => {
  const { hmac } = require('@noble/hashes/hmac.js');
  const { sha256 } = require('@noble/hashes/sha2.js');
  const out = await runKdf(pw, salt, rounds);
  return `v3$${rounds}$${salt}$${hex(hmac(sha256, new TextEncoder().encode(pepper), out))}`;
};

describe('S1: Keystore-pepper (v3) rows', () => {
  beforeEach(() => {
    mockPepper = PEPPER;
  });

  it('a new row is v3 when the Keystore answers, and the pepper is not in it', async () => {
    const row = await hashPasswordRow('secret123', SALT);
    expect(row.hash).toBe(await v3('secret123', 2000));
    expect(row.hash).not.toContain(PEPPER);
    expect(row.hash).not.toBe(await v2('secret123', 2000)); // the pepper changes the digest
    expect((await verifyPasswordRow('secret123', SALT, row.hash)).ok).toBe(true);
    expect((await verifyPasswordRow('secret124', SALT, row.hash)).ok).toBe(false);
  });

  it('a new row falls back to v2 when the Keystore does not answer (never a lockout)', async () => {
    mockPepper = null;
    const row = await hashPasswordRow('secret123', SALT);
    expect(row.hash).toBe(await v2('secret123', 2000));
  });

  it('a copied DB is useless: the same row with another pepper does not verify', async () => {
    const hash = await v3('secret123', 2000);
    mockPepper = 'cd'.repeat(32);
    expect((await verifyPasswordRow('secret123', SALT, hash)).ok).toBe(false);
  });

  it('a v3 row with no pepper is "cannot say" (throws), never a wrong password', async () => {
    const hash = await v3('secret123', 2000);
    mockPepper = null;
    await expect(verifyPasswordRow('secret123', SALT, hash)).rejects.toBeInstanceOf(
      PepperUnavailableError,
    );
    await expect(verifyPasswordRow('wrong-one', SALT, hash)).rejects.toBeInstanceOf(
      PepperUnavailableError,
    );
  });

  it('a v2 row moves to v3 (same salt, same count when it is fine): proven, applied, old password still works', async () => {
    const hash = await v2('right-pass', 2000);
    const { did, applied } = await run('right-pass', hash);
    expect(did).toBe(true);
    expect(mockStore.get(KEY)).toBe(await v3('right-pass', 2000));
    expect(applied).toEqual([await v3('right-pass', 2000)]);
    expect((await verifyPasswordRow('right-pass', SALT, applied[0])).ok).toBe(true);
    expect((await verifyPasswordRow('wrong-pass', SALT, applied[0])).ok).toBe(false);
  });

  it("a v2 row at a poor count moves to v3 at this phone's count", async () => {
    const { did } = await run('right-pass', await v2('right-pass', 200));
    expect(did).toBe(true);
    expect(mockStore.get(KEY)).toBe(await v3('right-pass', 2000));
  });

  it('a legacy SHA-256 row moves straight to v3', async () => {
    const { did } = await run('right-pass', await hashPasswordLegacy('right-pass', SALT));
    expect(did).toBe(true);
    expect(mockStore.get(KEY)).toBe(await v3('right-pass', 2000));
  });

  it('a v3 row at the right count is left alone; a v3 row at a poor count is re-counted as v3', async () => {
    expect((await run('right-pass', await v3('right-pass', 2000))).did).toBe(false);
    expect(mockWrites).toEqual([]);
    const { did } = await run('right-pass', await v3('right-pass', 200));
    expect(did).toBe(true);
    expect(mockStore.get(KEY)).toBe(await v3('right-pass', 2000));
  });

  it('the Keystore does not answer at migration time: the v2 row stays, nothing is written', async () => {
    const hash = await v2('right-pass', 2000);
    mockStore.set(KEY, hash);
    const result = await verifyPasswordRow('right-pass', SALT, hash); // pepper still there for the verify
    mockPepper = null;
    const did = await upgradeRowInBackground(result, 'right-pass', SALT, hash, {
      key: KEY,
      current: () => hash,
      apply: () => undefined,
    });
    expect(did).toBe(false);
    expect(mockStore.get(KEY)).toBe(hash);
    expect(mockWrites).toEqual([]);
  });

  it('the pepper vanishes right after the new row was written: the proof fails and the v2 row is put back', async () => {
    const hash = await v2('right-pass', 2000);
    mockStore.set(KEY, hash);
    const result = await verifyPasswordRow('right-pass', SALT, hash);
    mockPepperCalls = 0;
    mockPepperGoneAfter = 1; // the grind sees it (call 1); the proof step (call 2) does not
    const did = await upgradeRowInBackground(result, 'right-pass', SALT, hash, {
      key: KEY,
      current: () => hash,
      apply: () => undefined,
    });
    expect(did).toBe(false);
    expect(mockStore.get(KEY)).toBe(hash); // restored, still valid
    expect((await verifyPasswordRow('right-pass', SALT, mockStore.get(KEY) as string)).ok).toBe(
      true,
    );
  });

  it('a wrong password never migrates a v2 row to v3', async () => {
    const hash = await v2('right-pass', 2000);
    const { did } = await run('wrong-pass', hash);
    expect(did).toBe(false);
    expect(mockStore.get(KEY)).toBe(hash);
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

describe('N1: only the KDF is timed', () => {
  it('a slow Keystore read does not make a strong v3 row look too heavy', async () => {
    mockPepper = 'ab'.repeat(32);
    mockDesired = 200;
    let clock = 5_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => clock);
    const hiddenFolder = require('../services/hiddenFolder');
    const realKdf = hiddenFolder.runKdf;
    jest.spyOn(hiddenFolder, 'runKdf').mockImplementation(async (...a: unknown[]) => {
      clock += 10; // the grind itself is fast
      return realKdf(...a);
    });
    const appPin = require('../services/appPin');
    appPin.getPepper.mockImplementationOnce(async () => {
      clock += 1500; // the Keystore is slow
      return mockPepper;
    });
    const hash = await v3('right-pass', 1000);
    const { did } = await run('right-pass', hash);
    expect(did).toBe(false);
    expect(mockStore.get(KEY)).toBe(hash);
  });
});

describe('F4: a failing rollback write', () => {
  const failTimes = (n: number, onlyValue: (v: string) => boolean) => {
    let left = n;
    return (_k: string, v: string) => {
      if (onlyValue(v) && left > 0) {
        left -= 1;
        throw new Error('disk busy');
      }
    };
  };
  async function corruptNewRow(hash: string, onProblem?: (m: string) => void) {
    mockStore.set(KEY, hash);
    const result = await verifyPasswordRow('right-pass', SALT, hash);
    const applied: string[] = [];
    const did = await upgradeRowInBackground(result, 'right-pass', SALT, hash, {
      key: KEY,
      current: () => hash,
      apply: (r) => {
        applied.push(r.hash);
      },
      onProblem,
    });
    return { did, applied };
  }

  it('restore fails once, then works on the retry: the old row is back', async () => {
    const hash = await v2('right-pass', 200);
    mockCorruptReadOf = KEY; // the new row never reads back
    mockSetHook = failTimes(1, (v) => v === hash);
    const { did, applied } = await corruptNewRow(hash);
    expect(did).toBe(false);
    expect(applied).toEqual([]);
    expect(mockStore.get(KEY)).toBe(hash);
  });

  it('restore fails twice but the stored new row proves the same password: it is kept and applied', async () => {
    const hash = await v2('right-pass', 200);
    mockSetHook = failTimes(2, (v) => v === hash);
    mockCorruptReadOf = null;
    // Make the first read-back of the new row fail once, so the rollback path runs.
    const repo = require('../data/settingsRepo');
    const realGet = repo.getSetting.getMockImplementation();
    let reads = 0;
    repo.getSetting.mockImplementation(async (db: unknown, key: string) => {
      reads += 1;
      return reads === 2 ? 'garbled' : realGet(db, key);
    });
    const problems: string[] = [];
    const { did, applied } = await corruptNewRow(hash, (m) => problems.push(m));
    repo.getSetting.mockImplementation(realGet);
    expect(did).toBe(true);
    expect(applied).toHaveLength(1);
    expect(mockStore.get(KEY)).toBe(applied[0]);
    expect((await verifyPasswordRow('right-pass', SALT, applied[0])).ok).toBe(true);
    expect(problems.length).toBeGreaterThan(0);
  });

  it('restore fails and the new row is not proven: CRITICAL log, onProblem, and a later verify retries', async () => {
    const hash = await v2('right-pass', 200);
    mockCorruptReadOf = KEY; // the new row never reads back right
    mockSetHook = failTimes(2, (v) => v === hash);
    const problems: string[] = [];
    const { did, applied } = await corruptNewRow(hash, (m) => problems.push(m));
    expect(did).toBe(false);
    expect(applied).toEqual([]);
    expect(problems.some((m) => m.includes('CRITICAL'))).toBe(true);
    expect(
      (appendErrorLog as jest.Mock).mock.calls.some((c) =>
        String(c[0].message).includes('CRITICAL'),
      ),
    ).toBe(true);
    expect(mockStore.get(KEY)).not.toBe(hash);
    // the disk recovers; the next upgrade call puts the old row back first
    mockSetHook = null;
    mockCorruptReadOf = null;
    const again = await verifyPasswordRow('right-pass', SALT, hash);
    await upgradeRowInBackground(again, 'right-pass', SALT, hash, {
      key: KEY,
      current: () => hash,
      apply: () => undefined,
    });
    expect(mockStore.get(KEY)).toBe(hash);
  });
});
