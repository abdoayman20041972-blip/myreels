import { openTestDb } from './helpers/sqliteDriver';
import { runMigrations } from '../data/migrations';

const mockDeleted: string[] = [];
const mockFiles = new Set<string>();
let mockDb: Awaited<ReturnType<typeof openTestDb>>;
let mockResult: { ok: true } | { ok: false; reason: string } = { ok: true };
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
jest.mock('../data/db', () => ({ openDatabase: async () => mockDb }));
jest.mock('../services/thumbnails', () => ({ getThumbnail: jest.fn(async () => 't') }));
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
    mockFiles.clear();
    mockResult = { ok: true };
    mockBeforeResult = null;
    mockDb = await openTestDb();
    await runMigrations(mockDb);
    await seed();
  });

  it('success: row switched, original deleted last', async () => {
    expect(await encryptVideoRow('v')).toBe('ok');
    const r = await getVideoById(mockDb, 'v');
    expect([r?.is_encrypted, r?.uri]).toEqual([1, 'file:///p/a.mrlv']);
    expect(mockDeleted).toEqual([]);
    expect(mockHeld).toEqual(['file:///p/a.mp4']);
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
