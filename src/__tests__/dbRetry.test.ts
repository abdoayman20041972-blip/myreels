/**
 * Comprehensive-audit finding 4.2 — openDatabase() must never cache a
 * REJECTED promise. The old code stored the attempt directly in the
 * module-scoped dbPromise: one transient failure (disk busy, an interrupted
 * WAL recovery, a one-off migration error) poisoned the slot for the whole
 * session, and every later openDatabase() re-threw the SAME stale rejection
 * instead of retrying the open.
 *
 * These tests drive the REAL src/data/db.ts (every other suite installs the
 * '../data/db' mock, so the connection cache itself was never covered)
 * against a scripted expo-sqlite mock. The module is re-required per case
 * because dbPromise lives in module scope.
 */

const mockOpenDatabaseAsync = jest.fn();
const mockRunMigrations = jest.fn();

jest.mock('expo-sqlite', () => ({
  // Delegate to a shared mock instance so every re-required copy of db.ts
  // (jest.resetModules below) observes the SAME call log and scripted
  // behavior.
  openDatabaseAsync: (...args: unknown[]) => mockOpenDatabaseAsync(...args),
}));

jest.mock('../data/migrations', () => ({
  runMigrations: (...args: unknown[]) => mockRunMigrations(...args),
}));

type DbModule = typeof import('../data/db');

/** dbPromise is module-scoped — a fresh require gives a clean cache slot. */
function freshDbModule(): DbModule {
  jest.resetModules();
  // Deliberate fresh require: dbPromise is module-scoped, so a named import
  // would reuse a cached module and never re-run the open logic.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('../data/db') as DbModule;
}

const fakeDb = {
  execAsync: jest.fn(async () => undefined),
};

describe('openDatabase failure recovery (comprehensive-audit 4.2)', () => {
  beforeEach(() => {
    mockOpenDatabaseAsync.mockReset();
    mockRunMigrations.mockReset().mockResolvedValue(undefined);
    fakeDb.execAsync.mockClear();
  });

  it('a transient open failure is not cached — the next call retries and succeeds', async () => {
    mockOpenDatabaseAsync
      .mockRejectedValueOnce(new Error('disk I/O error (transient)'))
      .mockResolvedValueOnce(fakeDb);

    const db = freshDbModule();

    // First call fails…
    await expect(db.openDatabase()).rejects.toThrow('disk I/O error (transient)');
    // …and the SECOND call on the SAME module instance must RETRY (the old
    // code re-threw the cached rejection and never touched the native
    // opener again).
    await expect(db.openDatabase()).resolves.toBe(fakeDb);
    expect(mockOpenDatabaseAsync).toHaveBeenCalledTimes(2);
    // The retried connection still goes through the PRAGMA setup.
    expect(fakeDb.execAsync).toHaveBeenCalledTimes(2);
  });

  it('a failed migration run also clears the slot for the next attempt', async () => {
    mockOpenDatabaseAsync.mockResolvedValue(fakeDb);
    mockRunMigrations.mockRejectedValueOnce(new Error('migration failed'));

    const db = freshDbModule();
    await expect(db.openDatabase()).rejects.toThrow('migration failed');

    mockRunMigrations.mockResolvedValue(undefined);
    await expect(db.openDatabase()).resolves.toBe(fakeDb);
    expect(mockOpenDatabaseAsync).toHaveBeenCalledTimes(2);
  });

  it('a successful open is still cached — exactly one native open per session', async () => {
    mockOpenDatabaseAsync.mockResolvedValue(fakeDb);

    const db = freshDbModule();
    const first = await db.openDatabase();
    const second = await db.openDatabase();

    expect(second).toBe(first);
    expect(mockOpenDatabaseAsync).toHaveBeenCalledTimes(1);
  });

  it('concurrent callers share one failed attempt; a later call still retries', async () => {
    mockOpenDatabaseAsync.mockRejectedValueOnce(new Error('busy'));

    const db = freshDbModule();
    const [a, b] = await Promise.allSettled([db.openDatabase(), db.openDatabase()]);
    expect(a.status).toBe('rejected');
    expect(b.status).toBe('rejected');
    // ONE shared attempt for the two racing callers — no double native open.
    expect(mockOpenDatabaseAsync).toHaveBeenCalledTimes(1);

    mockOpenDatabaseAsync.mockResolvedValueOnce(fakeDb);
    await expect(db.openDatabase()).resolves.toBe(fakeDb);
    expect(mockOpenDatabaseAsync).toHaveBeenCalledTimes(2);
  });
});
