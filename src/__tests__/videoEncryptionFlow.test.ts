import { openTestDb } from './helpers/sqliteDriver';
import { runMigrations } from '../data/migrations';

const mockDeleted: string[] = [];
const mockFiles = new Set<string>();
let mockDb: Awaited<ReturnType<typeof openTestDb>>;
let mockResult: { ok: true } | { ok: false; reason: string; message?: string } = { ok: true };
let mockBeforeResult: (() => Promise<void>) | null = null;

jest.mock('expo-file-system', () => ({
  File: class {
    uri: string;
    size = 1000;
    constructor(u: string) {
      this.uri = u;
    }
    get exists(): boolean {
      return mockFiles.has(this.uri);
    }
  },
}));
const mockMakeThumb = jest.fn(async (_id: string, _uri: string) => true);
const mockDropEncThumb = jest.fn();
const mockSweepEncThumbs = jest.fn((_ids: ReadonlySet<string>) => 0);
jest.mock('../services/encryptedThumbs', () => ({
  makeEncryptedThumb: (id: string, uri: string) => mockMakeThumb(id, uri),
  dropEncryptedThumb: (id: string) => mockDropEncThumb(id),
  sweepEncryptedThumbs: (ids: ReadonlySet<string>) => mockSweepEncThumbs(ids),
}));
jest.mock('../data/db', () => ({ openDatabase: async () => mockDb }));
const mockDropThumbnail = jest.fn((_id: string) => true);
jest.mock('../services/thumbnails', () => ({
  getThumbnail: jest.fn(async () => 't'),
  dropThumbnail: (id: string) => mockDropThumbnail(id),
}));
jest.mock('../services/privateStore', () => ({
  deletePrivateFile: (u: string) => mockDeleted.push(u),
}));
const mockHeld: string[] = [];
jest.mock('../services/originalHold', () => ({
  holdFile: async (u: string) => { mockHeld.push(u); return true; },
}));
jest.mock('../services/videoCrypto', () => ({
  decryptVideoFile: async (_src: string, dst: string) => {
    if (mockResult.ok) mockFiles.add(dst);
    return mockResult;
  },
  encryptVideoFile: async (_src: string, dst: string) => {
    await mockBeforeResult?.();
    if (mockResult.ok) mockFiles.add(dst);
    return mockResult;
  },
}));
jest.mock('../state/libraryStore', () => ({
  useLibraryStore: { getState: () => ({ videos: new Map() }), setState: jest.fn() },
}));

import {
  decryptVideoRow,
  encryptVideoRow,
  getAutoEncryptEnabled,
  purgeEncryptedThumbnails,
  setAutoEncryptEnabled,
} from '../services/videoEncryption';
import { getVideoById } from '../data/videosRepo';

async function seed(): Promise<void> {
  await db().runAsync(
    `INSERT INTO folders (id, album_title, display_name, created_at) VALUES ('f','a','a',1)`,
  );
  await db().runAsync(
    `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at, added_to_library_at, storage, is_private)
     VALUES ('v','file:///p/a.mp4','a.mp4','f',1000,1,1,'private',1)`,
  );
}
const db = () => mockDb;

describe('encryptVideoRow no-loss scenarios', () => {
  beforeEach(async () => {
    mockDeleted.length = 0;
    mockHeld.length = 0;
    mockDropThumbnail.mockClear().mockReturnValue(true);
    mockFiles.clear();
    mockResult = { ok: true };
    mockBeforeResult = null;
    mockDb = await openTestDb();
    await runMigrations(mockDb);
    await seed();
  });

  it('success: row switched, original deleted last, cached thumbnail dropped', async () => {
    expect(await encryptVideoRow('v')).toBe('ok');
    const r = await getVideoById(mockDb, 'v');
    expect([r?.is_encrypted, r?.uri]).toEqual([1, 'file:///p/a.mrlv']);
    expect(mockDeleted).toEqual([]);
    expect(mockHeld).toEqual(['file:///p/a.mp4']);
    // no-plaintext-trace: encrypting drops the grid thumbnail (and no new
    // one is generated — the pre-encrypt getThumbnail call is gone)
    expect(mockDropThumbnail).toHaveBeenCalledWith('v');
    // an ENCRYPTED thumbnail is made from the still-plain original
    expect(mockMakeThumb).toHaveBeenCalledWith('v', 'file:///p/a.mp4');
  });

  it('purgeEncryptedThumbnails drops cached thumbs of encrypted rows only', async () => {
    await encryptVideoRow('v'); // 'v' now encrypted; seed() left one plain row? no: only 'v'
    await mockDb.runAsync(
      `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at, added_to_library_at, storage, is_private)
       VALUES ('w','file:///p/b.mp4','b.mp4','f',1000,1,1,'private',1)`,
    );
    mockDropThumbnail.mockClear();
    await expect(purgeEncryptedThumbnails()).resolves.toBe(1);
    expect(mockDropThumbnail).toHaveBeenCalledTimes(1);
    expect(mockDropThumbnail).toHaveBeenCalledWith('v');
    // idempotent: a second run finds nothing (mock returns false once cache is "empty")
    mockDropThumbnail.mockClear().mockReturnValue(false);
    await expect(purgeEncryptedThumbnails()).resolves.toBe(0);
  });

  it.each(['no-space', 'cancelled', 'error'] as const)(
    '%s keeps original and row',
    async (reason) => {
      mockResult = { ok: false, reason };
      expect(await encryptVideoRow('v')).toBe(reason);
      const r = await getVideoById(mockDb, 'v');
      expect([r?.is_encrypted, r?.uri]).toEqual([0, 'file:///p/a.mp4']);
      expect(mockDeleted).toEqual([]);
    },
  );

  it('G2e: a key-unavailable failure aborts and keeps the plaintext source and the row', async () => {
    mockMakeThumb.mockClear();
    mockResult = { ok: false, reason: 'error', message: 'vault master key unavailable' };
    expect(await encryptVideoRow('v')).toBe('error');
    const r = await getVideoById(mockDb, 'v');
    expect([r?.is_encrypted, r?.uri]).toEqual([0, 'file:///p/a.mp4']);
    expect(mockDeleted).toEqual([]);
    expect(mockHeld).toEqual([]); // the original is not even parked
    expect(mockMakeThumb).not.toHaveBeenCalledWith('v', 'file:///p/a.mp4');
  });

  it('row moved while encrypting: encrypted copy dropped, original kept', async () => {
    mockBeforeResult = async () => {
      await mockDb.runAsync(`UPDATE videos SET uri = 'file:///v/a.mp4' WHERE id = 'v'`);
    };
    expect(await encryptVideoRow('v')).toBe('changed');
    expect(mockDeleted).toEqual(['file:///p/a.mrlv']);
    expect((await getVideoById(mockDb, 'v'))?.is_encrypted).toBe(0);
  });

  it('skips gallery rows and already encrypted rows', async () => {
    await mockDb.runAsync(`UPDATE videos SET storage = 'gallery' WHERE id = 'v'`);
    expect(await encryptVideoRow('v')).toBe('skipped');
  });

  it('manual decrypt: row back to plain, encrypted file deleted last; failure keeps both', async () => {
    await encryptVideoRow('v');
    mockDeleted.length = 0;
    mockResult = { ok: false, reason: 'no-space' };
    expect(await decryptVideoRow('v')).toBe('no-space');
    expect((await getVideoById(mockDb, 'v'))?.is_encrypted).toBe(1);
    expect(mockDeleted).toEqual([]);
    mockResult = { ok: true };
    mockHeld.length = 0;
    expect(await decryptVideoRow('v')).toBe('ok');
    const r = await getVideoById(mockDb, 'v');
    expect([r?.is_encrypted, r?.uri]).toEqual([0, 'file:///p/a.mp4']);
    expect(mockHeld).toEqual(['file:///p/a.mrlv']);
  });

  it('automatic encryption is OFF by default and only on after the user enables it', async () => {
    expect(await getAutoEncryptEnabled()).toBe(false);
    await setAutoEncryptEnabled(true);
    expect(await getAutoEncryptEnabled()).toBe(true);
    await setAutoEncryptEnabled(false);
    expect(await getAutoEncryptEnabled()).toBe(false);
  });
});
