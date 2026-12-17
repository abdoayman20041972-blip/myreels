import { MAX_PARKED_PER_RUN, resetSweepLogForTests, sweepOrphanPrivateFiles } from '../services/privateFileSweep';
import { runMigrations } from '../data/migrations';
import { openTestDb, type RealSqliteDb } from './helpers/sqliteDriver';

/**
 * Phase-3 coverage: the sweep that parks (holds) private files no DB row
 * references. REAL service over REAL SQLite (node:sqlite) with a fake
 * expo-file-system and a fake hold — the same harness as legacyPurge.test.
 * The pure selection logic (grace window, unknown mtime) is covered by
 * orphans.test.ts; these tests pin the plumbing: db-down safety, per-area
 * failure isolation, referenced files untouched, counting and logging.
 */

const mockDbRef: { current: RealSqliteDb | null } = { current: null };
let mockDbShouldThrow = false;
jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => {
    if (mockDbShouldThrow) {
      throw new Error('db down');
    }
    return mockDbRef.current;
  }),
}));

// Fake FS entries. The File class lives INSIDE the factory (jest hoists
// jest.mock above every declaration, so an outer class is still in its TDZ
// when the factory runs — "Right-hand side of 'instanceof' is not an
// object"). Tests build files through the mocked module (see fsFile below).
const mockAreaFiles: Record<string, unknown[]> = { downloads: [], vault: [], private: [] };
const mockAreaThrows = new Set<string>();
jest.mock('expo-file-system', () => ({
  File: class FakeFile {
    uri: string;
    mtime: number | undefined;
    constructor(uri: string, mtime: number | undefined) {
      this.uri = uri;
      this.mtime = mtime;
    }
    get modificationTime() {
      return this.mtime;
    }
    get creationTime() {
      return undefined;
    }
  },
  Paths: { document: '/data/files' },
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const MockedFile = (require('expo-file-system') as { File: new (u: string, m?: number) => unknown }).File;
const fsFile = (uri: string, mtime?: number) => new MockedFile(uri, mtime);

jest.mock('../services/privateStore', () => ({
  privateDirIfExisting: jest.fn((area: string) => {
    if (!(area in mockAreaFiles)) {
      return null;
    }
    return {
      list: () => {
        if (mockAreaThrows.has(area)) {
          throw new Error(`list ${area} failed`);
        }
        return mockAreaFiles[area];
      },
    };
  }),
}));

const mockHeld: { uri: string; reason: string }[] = [];
jest.mock('../services/originalHold', () => ({
  holdFile: jest.fn((uri: string, reason: string) => {
    mockHeld.push({ uri, reason });
    return { uri };
  }),
}));

const mockLogs: { message?: string }[] = [];
jest.mock('../ui/errorLog', () => ({
  appendErrorLog: jest.fn((e: { message?: string }) => {
    mockLogs.push(e);
  }),
}));

// 8.3.0 — the migration state the sweep must respect. `idle` is the normal
// case; `running` and `completed_copy_all` must suspend it completely.
let mockMigrationStatus = 'idle';
jest.mock('../services/storageSettings', () => ({
  getMigrationState: jest.fn(async () => ({
    status: mockMigrationStatus,
    mode: 'copy-all',
    lastVideoId: null,
    movedCount: 0,
    movedBytes: 0,
    failedIds: [],
    updatedAt: 0,
  })),
  getExternalRootUri: jest.fn(async () => null),
}));
jest.mock('../services/permissions', () => ({ hasAllFilesAccess: () => false }));

const OLD = Date.now() - 10 * 60 * 1000; // beyond the 60s grace
const FRESH = Date.now() - 5 * 1000; // inside the grace window

async function insertFolder(id: string): Promise<void> {
  await mockDbRef.current!.runAsync(
    `INSERT INTO folders (id, album_title, display_name, created_at) VALUES (?, ?, ?, 1)`,
    [id, id, id],
  );
}

async function insertVideo(id: string, uri: string): Promise<void> {
  await mockDbRef.current!.runAsync(
    `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at,
       added_to_library_at, storage, is_hidden, is_private)
     VALUES (?, ?, ?, 'vault', 1000, 1, 1, 'private', 1, 0)`,
    [id, uri, `${id}.mp4`],
  );
}

describe('sweepOrphanPrivateFiles (real service + real SQLite)', () => {
  let db: RealSqliteDb;

  beforeEach(async () => {
    db = await openTestDb();
    mockDbRef.current = db;
    mockDbShouldThrow = false;
    await runMigrations(db);
    await insertFolder('vault');
    mockAreaFiles.downloads = [];
    mockAreaFiles.vault = [];
    mockAreaFiles.private = [];
    mockAreaThrows.clear();
    mockHeld.length = 0;
    mockLogs.length = 0;
    mockMigrationStatus = 'idle';
    resetSweepLogForTests();
  });

  afterEach(() => {
    db.close();
    mockDbRef.current = null;
  });

  it('parks an old unreferenced file, keeps referenced and fresh files', async () => {
    await insertVideo('v1', '/data/files/myreels-vault/kept.mp4');
    mockAreaFiles.vault = [
      fsFile('/data/files/myreels-vault/kept.mp4', OLD), // referenced
      fsFile('/data/files/myreels-vault/stray.mp4', OLD), // orphan
      fsFile('/data/files/myreels-vault/fresh.mp4', FRESH), // grace
      fsFile('/data/files/myreels-vault/nomtime.mp4', undefined), // unknown age
    ];
    const deleted = await sweepOrphanPrivateFiles();
    expect(deleted).toBe(1);
    expect(mockHeld).toEqual([{ uri: '/data/files/myreels-vault/stray.mp4', reason: 'orphan' }]);
    expect(mockLogs.some((l) => l.message?.includes('parked 1 orphan'))).toBe(true);
  });

  it('returns 0 and never touches the FS when the db is unavailable', async () => {
    mockDbShouldThrow = true;
    mockAreaFiles.vault = [fsFile('/data/files/myreels-vault/stray.mp4', OLD)];
    const deleted = await sweepOrphanPrivateFiles();
    expect(deleted).toBe(0);
    expect(mockHeld).toEqual([]);
    expect(mockLogs.some((l) => l.message?.includes('skipped (db unavailable)'))).toBe(true);
  });

  it('H4: a failing area makes the whole sweep skip (incomplete picture), logged once', async () => {
    mockAreaThrows.add('vault');
    await insertVideo('v1', '/data/files/myreels-private/kept.mp4');
    mockAreaFiles.private = [
      fsFile('/data/files/myreels-private/kept.mp4', OLD),
      fsFile('/data/files/myreels-private/kept2.mp4', FRESH),
      fsFile('/data/files/myreels-private/stray.mp4', OLD),
    ];
    expect(await sweepOrphanPrivateFiles()).toBe(0);
    expect(await sweepOrphanPrivateFiles()).toBe(0);
    expect(mockHeld).toEqual([]);
    expect(mockLogs.some((l) => l.message?.includes('area vault failed'))).toBe(true);
    expect(mockLogs.filter((l) => l.message?.includes('a folder could not be listed')).length).toBe(1);
  });

  it('a fully referenced set parks nothing and logs no summary', async () => {
    await insertVideo('v1', '/data/files/myreels-vault/kept.mp4');
    mockAreaFiles.vault = [fsFile('/data/files/myreels-vault/kept.mp4', OLD)];
    const deleted = await sweepOrphanPrivateFiles();
    expect(deleted).toBe(0);
    expect(mockHeld).toEqual([]);
    expect(mockLogs.some((l) => l.message?.includes('parked'))).toBe(false);
  });

  it('8.0.0 F4: parks NOTHING when the library has no rows at all', async () => {
    mockAreaFiles.vault = [
      fsFile('/data/files/myreels-vault/a.mrlv', OLD),
      fsFile('/data/files/myreels-vault/b.mrlv', OLD),
    ];
    expect(await sweepOrphanPrivateFiles()).toBe(0);
    expect(mockHeld).toEqual([]);
    expect(mockLogs.some((l) => l.message?.includes('keeping everything'))).toBe(true);
  });

  it('8.0.0 F4: parks NOTHING when more than half of the files look orphaned', async () => {
    await insertVideo('v1', '/data/files/myreels-vault/kept.mp4');
    mockAreaFiles.vault = [
      fsFile('/data/files/myreels-vault/kept.mp4', OLD),
      fsFile('/data/files/myreels-vault/x.mp4', OLD),
      fsFile('/data/files/myreels-vault/y.mp4', OLD),
    ];
    expect(await sweepOrphanPrivateFiles()).toBe(0);
    expect(mockHeld).toEqual([]);
  });

  it('H4: parks at most MAX_PARKED_PER_RUN files in one run', async () => {
    for (let i = 0; i < 3; i += 1) {
      await insertVideo(`k${i}`, `/data/files/myreels-vault/k${i}.mp4`);
    }
    const files = [0, 1, 2].map((i) => fsFile(`/data/files/myreels-vault/k${i}.mp4`, OLD));
    for (let i = 0; i < MAX_PARKED_PER_RUN + 10; i += 1) {
      files.push(fsFile(`/data/files/myreels-vault/s${i}.mp4`, OLD));
    }
    // strays are a minority only when there are enough referenced files
    for (let i = 3; i < MAX_PARKED_PER_RUN + 20; i += 1) {
      await insertVideo(`k${i}`, `/data/files/myreels-vault/k${i}.mp4`);
      files.push(fsFile(`/data/files/myreels-vault/k${i}.mp4`, OLD));
    }
    mockAreaFiles.vault = files;
    expect(await sweepOrphanPrivateFiles()).toBe(MAX_PARKED_PER_RUN);
  });
});

/**
 * 8.3.0 — while a storage migration owns the folders, this sweep must not touch
 * a single file: after an Option B copy-all every row points at the shared
 * volume while the internal originals still sit in place ON PURPOSE, so they
 * would all look like orphans and be parked in the hold folder.
 */
describe('suspended by the storage migration', () => {
  let db: RealSqliteDb;

  beforeEach(async () => {
    db = await openTestDb();
    mockDbRef.current = db;
    mockDbShouldThrow = false;
    await runMigrations(db);
    await insertFolder('vault');
    mockAreaFiles.downloads = [];
    mockAreaFiles.vault = [];
    mockAreaFiles.private = [];
    mockAreaThrows.clear();
    mockHeld.length = 0;
    mockLogs.length = 0;
    resetSweepLogForTests();
  });

  afterEach(() => {
    db.close();
    mockDbRef.current = null;
    mockMigrationStatus = 'idle';
  });

  it.each(['running', 'completed_copy_all'])(
    'parks nothing while the state is %s',
    async (status) => {
      // The row already points at the external copy; the internal file is the
      // verified rollback copy the user has not agreed to delete.
      await insertVideo('v1', 'file:///storage/emulated/0/.sys_data_01/v/m_v1.mrlv');
      mockAreaFiles.vault = [fsFile('/data/files/myreels-vault/m_v1.mrlv', OLD)];
      mockMigrationStatus = status;

      await expect(sweepOrphanPrivateFiles()).resolves.toBe(0);
      expect(mockHeld).toEqual([]);
    },
  );

  it('resumes normally once the migration is done', async () => {
    await insertVideo('v1', 'file:///storage/emulated/0/.sys_data_01/v/m_v1.mrlv');
    // A referenced sibling keeps the picture sane (the sweep refuses a run in
    // which EVERY listed file looks orphaned).
    await insertVideo('v2', '/data/files/myreels-vault/kept.mrlv');
    mockAreaFiles.vault = [
      fsFile('/data/files/myreels-vault/m_v1.mrlv', OLD),
      fsFile('/data/files/myreels-vault/kept.mrlv', OLD),
    ];
    mockMigrationStatus = 'done';

    await expect(sweepOrphanPrivateFiles()).resolves.toBe(1);
    expect(mockHeld.map((h) => h.uri)).toEqual(['/data/files/myreels-vault/m_v1.mrlv']);
  });
});
