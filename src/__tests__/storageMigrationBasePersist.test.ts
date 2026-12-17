/**
 * 8.3.1 — the destination is remembered as soon as it is proven usable.
 *
 * It used to be written only when a run reached «done». Between «copied
 * everything» (the DEFAULT mode's end state) and «done» the library rows
 * already point outside the sandbox, so every reader that trusted only the
 * stored base treated migrated blobs as sandbox files — and the delete path
 * took a cross-mount `move()`.
 */

const setCalls: (string | null)[] = [];
const measuredPaths: string[] = [];
let mockStoredBase: string | null = null;
let foldersWork = true;

jest.mock('expo-file-system', () => ({
  Paths: {
    document: { uri: 'file:///data/user/0/com.abdo.myreels/files' },
    cache: { uri: 'file:///data/user/0/com.abdo.myreels/cache' },
  },
  File: class {},
  Directory: class {
    exists = false;
    create() {}
    list() {
      return [];
    }
  },
  FileMode: { ReadOnly: 'r', Truncate: 'w' },
}));

jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({})) }));
jest.mock('../data/videosRepo', () => ({ getAllVideos: jest.fn(async () => []) }));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));
jest.mock('../state/libraryStore', () => ({
  useLibraryStore: { getState: () => ({ videos: new Map() }), setState: jest.fn() },
}));
jest.mock('../services/privateStore', () => ({ ensureNomediaFile: () => true }));
jest.mock('../services/videoCrypto', () => ({ cleanPlaybackTemp: jest.fn() }));

jest.mock('../services/permissions', () => ({
  hasAllFilesAccess: () => true,
  externalStorageRoot: () => '/storage/emulated/0',
  freeBytesAtPath: (path: string) => {
    measuredPaths.push(path);
    return 50 * 1024 * 1024 * 1024;
  },
}));

jest.mock('../services/storageSettings', () => ({
  getExternalRootUri: async () => mockStoredBase,
  setExternalRootUri: async (uri: string | null) => {
    setCalls.push(uri);
    mockStoredBase = uri;
  },
  getMigrationState: async () => ({
    status: 'idle',
    mode: 'copy-all',
    lastVideoId: null,
    movedCount: 0,
    movedBytes: 0,
    failedIds: [],
    updatedAt: 0,
  }),
  setMigrationState: async () => undefined,
  getMigrationLedger: async () => [],
  setMigrationLedger: async () => undefined,
  setStorageTargetMode: async () => undefined,
}));

import { prepareMigration } from '../services/storageMigration';
import type { MigrationDb, MigrationIo } from '../services/storageMigration';

const fakeIo = {
  ensureDir: () => foldersWork,
  probeWritable: async () => foldersWork,
  listFiles: () => [],
} as unknown as MigrationIo;

const fakeDb = {
  listCandidates: async () => [],
  countUnencryptedPrivate: async () => 0,
} as unknown as MigrationDb;

beforeEach(() => {
  setCalls.length = 0;
  measuredPaths.length = 0;
  mockStoredBase = null;
  foldersWork = true;
});

describe('prepareMigration', () => {
  it('persists the destination base once the folders are ready', async () => {
    const pre = await prepareMigration({ mode: 'copy-all', io: fakeIo, db: fakeDb });

    expect(pre.foldersReady).toBe(true);
    expect(pre.externalBase).toBe('file:///storage/emulated/0/.sys_data_01');
    expect(setCalls).toEqual(['file:///storage/emulated/0/.sys_data_01']);
  });

  it('does not persist a folder that could not be prepared', async () => {
    foldersWork = false;
    const pre = await prepareMigration({ mode: 'copy-all', io: fakeIo, db: fakeDb });

    expect(pre.foldersReady).toBe(false);
    expect(setCalls).toEqual([]);
  });

  it('measures free space with a filesystem path, not the file:// uri', async () => {
    await prepareMigration({ mode: 'copy-all', io: fakeIo, db: fakeDb });

    expect(measuredPaths).toEqual(['/storage/emulated/0/.sys_data_01']);
  });

  it('reads a real free-space number instead of NaN, so the start is not blocked', async () => {
    const pre = await prepareMigration({ mode: 'copy-all', io: fakeIo, db: fakeDb });

    expect(Number.isFinite(pre.freeBytes)).toBe(true);
    expect(pre.enoughSpace).toBe(true);
    expect(pre.missingBytes).toBe(0);
  });
});
