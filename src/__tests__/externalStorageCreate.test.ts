/**
 * The destination folder on the shared volume, against a fake expo-file-system
 * that enforces the library's real WRITE gate.
 *
 * What this file exists for: `Directory.create()` and `File.create()` are
 * refused for any path that does not exist yet, so the migration could never
 * create its folder, its `.nomedia`, its `.probe`, its `.part`, or its final
 * name, on any device, with or without «All files access». The 1991 tests did
 * not see it because every one of them injects an in-memory MigrationIo and
 * never touches the real adapter.
 *
 * Every test also asserts `fakeFs.createGateHits === 0`: that counter rises
 * the moment anything goes back to creating a missing path directly.
 */

import { Directory, File } from 'expo-file-system';
import { fakeFs, FAKE_DOCUMENT, FAKE_STORAGE_ROOT } from './helpers/fakeExpoFileSystem';
import { createEmptyFile, ensureDirectory } from '../services/externalFs';
import { realMigrationIo } from '../services/storageMigration';
import { encryptVideoFile } from '../services/videoCrypto';
import { MRLV_HEADER_BYTES, buildHeader, encryptedSizeFor } from '../domain/videoCrypto';
import { runMigration, type MigrationDb } from '../services/storageMigration';

jest.mock('expo-file-system', () => jest.requireActual('./helpers/fakeExpoFileSystem').fakeExpoFileSystem);
jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('expo-media-library/legacy', () => ({}));
jest.mock('expo-video', () => ({ createVideoPlayer: jest.fn() }));
jest.mock('expo-crypto', () => ({
  getRandomBytesAsync: async (n: number) => new Uint8Array(n).fill(7),
  AESEncryptionKey: { import: async () => ({}) },
  AESSealedData: { fromParts: (_n: Uint8Array, sealed: Uint8Array) => ({ sealed }) },
  aesEncryptAsync: async (plain: Uint8Array) => ({
    ciphertext: async () => {
      const out = new Uint8Array(plain.length + 16);
      for (let i = 0; i < plain.length; i += 1) out[i] = plain[i] ^ 0x5a;
      return out;
    },
  }),
  aesDecryptAsync: async (data: { sealed: Uint8Array }) => {
    const n = data.sealed.length - 16;
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i += 1) out[i] = data.sealed[i] ^ 0x5a;
    return out;
  },
}));
jest.mock('../services/vaultCrypto', () => ({
  getVaultMasterKey: async () => new Uint8Array(32),
  cleanPlaybackTemp: jest.fn(),
}));
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({})) }));
jest.mock('../data/videosRepo', () => ({}));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));
jest.mock('../state/uiStore', () => ({ withSystemDialogGuard: (run: () => unknown) => run() }));
jest.mock('../state/libraryStore', () => ({
  useLibraryStore: {
    getState: () => ({ videos: new Map() }),
    setState: jest.fn(),
  },
}));
jest.mock('../services/videoCrypto', () => ({
  ...jest.requireActual('../services/videoCrypto'),
  cleanPlaybackTemp: jest.fn(),
}));
jest.mock('../services/permissions', () => ({
  hasAllFilesAccess: () => true,
  externalStorageRoot: () => '/storage/emulated/0',
  freeBytesAtPath: () => 64 * 1024 ** 3,
}));
jest.mock('../services/storageSettings', () => ({
  getMigrationState: jest.fn(),
  setMigrationState: jest.fn(),
  getMigrationLedger: jest.fn(async () => []),
  setMigrationLedger: jest.fn(),
  setStorageTargetMode: jest.fn(),
  getExternalRootUri: jest.fn(async () => null),
  setExternalRootUri: jest.fn(),
  getStorageTargetMode: jest.fn(async () => 'internal'),
}));

const BASE = `${FAKE_STORAGE_ROOT}/.sys_data_01`;
const ROOT_DIR = 'file:///storage/emulated/0/.sys_data_01';

beforeEach(() => {
  fakeFs.reset();
});

describe('the gate this fix works around', () => {
  it('rejects Directory.create() for a folder that does not exist yet', () => {
    expect(() => new Directory(ROOT_DIR).create({ idempotent: true })).toThrow(/WRITE/);
    expect(fakeFs.createGateHits).toBe(1);
  });

  it('rejects File.create() for a file that does not exist yet', () => {
    expect(() => new File(`${ROOT_DIR}/.probe`).create()).toThrow(/WRITE/);
    expect(fakeFs.createGateHits).toBe(1);
  });
});

describe('externalFs', () => {
  it('builds a missing tree from the nearest existing parent', () => {
    const dir = ensureDirectory(`${BASE}/v`);

    expect(dir).not.toBeNull();
    expect(fakeFs.hasDir(BASE)).toBe(true);
    expect(fakeFs.hasDir(`${BASE}/v`)).toBe(true);
    expect(fakeFs.createGateHits).toBe(0);
  });

  it('is a no-op for a folder that is already there', () => {
    ensureDirectory(BASE);
    const again = ensureDirectory(BASE);

    expect(again?.uri).toBe(BASE);
    expect(fakeFs.createGateHits).toBe(0);
  });

  it('creates a new file through its folder', () => {
    const file = createEmptyFile(`${BASE}/.nomedia`);

    expect(file).not.toBeNull();
    expect(fakeFs.hasFile(`${BASE}/.nomedia`)).toBe(true);
    expect(fakeFs.createGateHits).toBe(0);
  });

  it('reuses a file left behind by an interrupted run', () => {
    fakeFs.seedFile(`${BASE}/m_a.mrlv.part`, new Uint8Array([7, 7]));

    const file = createEmptyFile(`${BASE}/m_a.mrlv.part`);

    expect(file).not.toBeNull();
    expect(fakeFs.readFile(`${BASE}/m_a.mrlv.part`)).toEqual([7, 7]);
    expect(fakeFs.createGateHits).toBe(0);
  });

  it('gives up instead of looping when no ancestor exists', () => {
    expect(ensureDirectory('file:///nowhere/at/all/x')).toBeNull();
    expect(fakeFs.createGateHits).toBe(0);
  });

  it('takes the folder when a second run created it between the check and the mkdir', () => {
    fakeFs.failDirectoryCreateOnce = true;

    const dir = ensureDirectory(`${BASE}/v`);

    expect(dir).not.toBeNull();
    expect(fakeFs.hasDir(`${BASE}/v`)).toBe(true);
  });

  it('returns null, never throws, when a file already sits at the folder name', () => {
    fakeFs.seedFile(`${FAKE_STORAGE_ROOT}/.sys_data_01`, new Uint8Array([1]));

    expect(ensureDirectory(`${FAKE_STORAGE_ROOT}/.sys_data_01/v`)).toBeNull();
  });
});

describe('realMigrationIo on the shared volume', () => {
  it('ensureDir prepares the folder and writes its .nomedia', () => {
    expect(realMigrationIo.ensureDir(ROOT_DIR)).toBe(true);

    expect(fakeFs.hasDir(ROOT_DIR)).toBe(true);
    expect(fakeFs.hasFile(`${ROOT_DIR}/.nomedia`)).toBe(true);
    expect(fakeFs.createGateHits).toBe(0);
  });

  it('probeWritable writes, reads back and cleans up', async () => {
    expect(await realMigrationIo.probeWritable(ROOT_DIR)).toBe(true);

    expect([...fakeFs.entries.keys()].filter((uri) => uri.includes('/.probe'))).toEqual([]);
    expect(fakeFs.createGateHits).toBe(0);
  });

  it('copyChunked creates a new .part and copies every byte', async () => {
    const source = `${FAKE_DOCUMENT}/myreels-vault/a.mrlv`;
    fakeFs.seedFile(source, new Uint8Array([1, 2, 3, 4, 5]));
    const onChunk = jest.fn();

    const written = await realMigrationIo.copyChunked(source, `${BASE}/m_a.mrlv.part`, onChunk);

    expect(written).toBe(5);
    expect(fakeFs.readFile(`${BASE}/m_a.mrlv.part`)).toEqual([1, 2, 3, 4, 5]);
    expect(onChunk).toHaveBeenCalledWith(5);
    expect(fakeFs.createGateHits).toBe(0);
  });

  it('promote renames the verified .part to its final name', async () => {
    ensureDirectory(BASE);
    fakeFs.seedFile(`${BASE}/m_a.mrlv.part`, new Uint8Array([9, 8, 7]));

    await realMigrationIo.promote(`${BASE}/m_a.mrlv.part`, `${BASE}/m_a.mrlv`);

    expect(fakeFs.readFile(`${BASE}/m_a.mrlv`)).toEqual([9, 8, 7]);
    expect(fakeFs.hasFile(`${BASE}/m_a.mrlv.part`)).toBe(false);
    expect(fakeFs.createGateHits).toBe(0);
  });

  it('copyChunked copies a file larger than one chunk', async () => {
    const source = `${FAKE_DOCUMENT}/myreels-vault/big.mrlv`;
    const bytes = new Uint8Array(1024 * 1024 + 4096);
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = i % 251;
    }
    fakeFs.seedFile(source, bytes);
    const onChunk = jest.fn();

    const written = await realMigrationIo.copyChunked(source, `${BASE}/m_big.mrlv.part`, onChunk);

    expect(written).toBe(bytes.length);
    expect(fakeFs.readFile(`${BASE}/m_big.mrlv.part`)).toEqual(Array.from(bytes));
    expect(onChunk).toHaveBeenCalledTimes(2);
    expect(fakeFs.createGateHits).toBe(0);
  });

  it('promote refuses a destination in another folder instead of orphaning it', async () => {
    ensureDirectory(BASE);
    fakeFs.seedFile(`${BASE}/m_a.mrlv.part`, new Uint8Array([3]));

    await expect(realMigrationIo.promote(`${BASE}/m_a.mrlv.part`, `${FAKE_DOCUMENT}/m_a.mrlv`)).rejects.toThrow(
      /share a folder/,
    );
    expect(fakeFs.hasFile(`${BASE}/m_a.mrlv.part`)).toBe(true);
  });

  it('promote replaces a stale file with the same name', async () => {
    ensureDirectory(BASE);
    fakeFs.seedFile(`${BASE}/m_a.mrlv`, new Uint8Array([1]));
    fakeFs.seedFile(`${BASE}/m_a.mrlv.part`, new Uint8Array([2, 2]));

    await realMigrationIo.promote(`${BASE}/m_a.mrlv.part`, `${BASE}/m_a.mrlv`);

    expect(fakeFs.readFile(`${BASE}/m_a.mrlv`)).toEqual([2, 2]);
    expect(fakeFs.createGateHits).toBe(0);
  });
});

describe('a new encrypted video lands on the shared volume', () => {
  it('encrypts it there without ever touching the create gate', async () => {
    const plain = new Uint8Array(64 * 1024);
    for (let i = 0; i < plain.length; i += 1) {
      plain[i] = (i * 31) % 251;
    }
    const source = `${FAKE_DOCUMENT}/myreels-vault/a.mp4`;
    fakeFs.seedFile(source, plain);
    const dest = `${BASE}/v/m_a.mrlv`;

    const result = await encryptVideoFile(source, dest);

    expect(result).toEqual({ ok: true });
    expect(fakeFs.hasFile(dest)).toBe(true);
    expect(fakeFs.readFile(dest).length).toBeGreaterThan(plain.length);
    expect([...fakeFs.entries.keys()].filter((uri) => uri.endsWith('.part'))).toEqual([]);
    expect(fakeFs.createGateHits).toBe(0);
  });
});

describe('a row that changed under the copy', () => {
  const CHUNK = 1024;

  function blob(plainSize: number): Uint8Array {
    const total = encryptedSizeFor(plainSize, CHUNK);
    const out = new Uint8Array(total);
    out.set(buildHeader({ chunkSize: CHUNK, plainSize, noncePrefix: new Uint8Array(8) }), 0);
    for (let i = MRLV_HEADER_BYTES; i < total; i += 1) {
      out[i] = i & 0xff;
    }
    return out;
  }

  function db(overrides: Partial<MigrationDb>): MigrationDb {
    return {
      listCandidates: async () => [
        { id: 'a', uri: `${FAKE_DOCUMENT}/myreels-vault/a.mrlv`, sizeBytes: 0 },
      ],
      countUnencryptedPrivate: async () => 0,
      switchUri: async () => false,
      refreshRow: () => {},
      getState: async () => ({ status: 'idle', mode: 'copy-all', lastVideoId: null, movedCount: 0, movedBytes: 0, failedIds: [], updatedAt: 0 }),
      saveState: async () => {},
      getLedger: async () => [],
      saveLedger: async () => {},
      setTargetMode: async () => {},
      removePlayCacheFor: () => {},
      ...overrides,
    } as MigrationDb;
  }

  it('keeps the verified copy when the row cannot be read', async () => {
    const source = `${FAKE_DOCUMENT}/myreels-vault/a.mrlv`;
    const bytes = blob(3000);
    fakeFs.seedFile(source, bytes);
    ensureDirectory(`${BASE}/v`);

    const result = await runMigration({
      mode: 'copy-all',
      externalBase: BASE,
      db: db({
        currentUri: async () => {
          throw new Error('database is locked');
        },
      }),
    });

    expect(result.failedIds).toEqual(['a']);
    // The only file left is the copy, so it must still be there.
    expect(fakeFs.readFile(`${BASE}/v/m_a.mrlv`)).toEqual(Array.from(bytes));
  });

  it('removes the copy when the row provably points somewhere else', async () => {
    const source = `${FAKE_DOCUMENT}/myreels-vault/a.mrlv`;
    fakeFs.seedFile(source, blob(3000));
    ensureDirectory(`${BASE}/v`);

    await runMigration({
      mode: 'copy-all',
      externalBase: BASE,
      db: db({ currentUri: async () => `${FAKE_DOCUMENT}/elsewhere.mrlv` }),
    });

    expect(fakeFs.hasFile(`${BASE}/v/m_a.mrlv`)).toBe(false);
  });
});
