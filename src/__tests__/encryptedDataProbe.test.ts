/** 8.0.0 Phase 2 (F1) — the probe behind the master-key guard fails SAFE. */
const mockDirs = new Map<string, { exists: boolean; items: { uri: string }[] }>();
/** Folders that cannot be listed (permission revoked / IO error). */
const mockUnreadable = new Set<string>();
let mockDbCount: number | 'throw' = 0;
let mockTrashCount = 0;

jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
  }
  class Directory {
    name: string;
    constructor(_base: unknown, name?: string) {
      // One argument = a full path (the 8.3.0 external folders); two = base+name.
      this.name = name ?? String(_base);
    }
    get exists() {
      return mockDirs.get(this.name)?.exists ?? false;
    }
    list() {
      if (mockUnreadable.has(this.name)) {
        throw new Error('unreadable');
      }
      const d = mockDirs.get(this.name);
      if (!d) {
        return [];
      }
      return d.items.map((i) => Object.assign(new File(i.uri), i));
    }
  }
  return { File, Directory, Paths: { document: 'doc' } };
});
// 8.3.0 — the external root: only reachable with «All files access».
let mockAccess = false;
let mockExternalBase: string | null = null;
jest.mock('../services/permissions', () => ({ hasAllFilesAccess: () => mockAccess }));
jest.mock('../services/storageSettings', () => ({
  getExternalRootUri: async () => mockExternalBase,
}));
jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({
    getFirstAsync: async (sql: string) => {
      if (mockDbCount === 'throw') {
        throw new Error('db down');
      }
      if (sql.includes('trash_items')) {
        return { n: mockTrashCount };
      }
      return { n: mockDbCount };
    },
  })),
}));

// the jest.setup mock replaces the module globally: load the REAL one
const real = jest.requireActual('../services/encryptedDataProbe') as typeof import('../services/encryptedDataProbe');

beforeEach(() => {
  mockDirs.clear();
  mockDbCount = 0;
  mockTrashCount = 0;
  mockAccess = false;
  mockExternalBase = null;
  mockUnreadable.clear();
});

describe('encryptedDataMayExist', () => {
  it('false on a clean device', async () => {
    await expect(real.encryptedDataMayExist()).resolves.toBe(false);
  });
  it('true for an encrypted video file', async () => {
    mockDirs.set('myreels-private', { exists: true, items: [{ uri: 'file:///x/a.mrlv' }] });
    await expect(real.encryptedDataMayExist()).resolves.toBe(true);
  });
  it('true for an encrypted vault photo', async () => {
    mockDirs.set('myreels-vault-images', { exists: true, items: [{ uri: 'file:///x/a.jpg.mrlc' }] });
    await expect(real.encryptedDataMayExist()).resolves.toBe(true);
  });
  it('G2d: a stray video thumbnail alone (no encrypted video) does NOT block new encryption', async () => {
    mockDirs.set('myreels-vthumbs', { exists: true, items: [{ uri: 'file:///x/t.thumb.mrlc' }] });
    await expect(real.encryptedDataMayExist()).resolves.toBe(false);
  });
  it('G2c: every probed directory (all vault kinds, all private areas, hold) is checked', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { VAULT_KINDS } = require('../domain/mediaVault');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PRIVATE_AREAS } = require('../domain/privateAreas');
    expect(real.PROBE_DIRS).toEqual(
      expect.arrayContaining([
        'myreels-vault-images',
        'myreels-vault',
        'myreels-private',
        'myreels-downloads',
        'myreels-trash',
        'myreels-hold',
      ]),
    );
    expect(real.PROBE_DIRS.length).toBe(VAULT_KINDS.length + PRIVATE_AREAS.length + 1);
    for (const dir of real.PROBE_DIRS) {
      mockDirs.clear();
      mockDirs.set(dir, { exists: true, items: [{ uri: 'file:///x/a.mrlv' }] });
      await expect(real.encryptedDataMayExist()).resolves.toBe(true);
      mockDirs.set(dir, { exists: true, items: [{ uri: 'file:///x/a.mrlc' }] });
      await expect(real.encryptedDataMayExist()).resolves.toBe(true);
      mockDirs.set(dir, { exists: true, items: [{ uri: 'file:///x/plain.mp4' }] });
      await expect(real.encryptedDataMayExist()).resolves.toBe(false);
    }
  });
  it('R3: a trash row whose library row is gone (or still encrypted) counts: the trash file has no .mrlv name', async () => {
    mockDirs.set('myreels-trash', { exists: true, items: [{ uri: 'file:///x/clip.mp4' }] });
    mockDbCount = 0; // no encrypted library row anywhere
    mockTrashCount = 1; // ...but a trash_items row has no videos row
    await expect(real.encryptedDataMayExist()).resolves.toBe(true);
    mockTrashCount = 0;
    await expect(real.encryptedDataMayExist()).resolves.toBe(false);
  });
  it('a trashed encrypted video (file named by its display name) is caught by its library row', async () => {
    mockDirs.set('myreels-trash', { exists: true, items: [{ uri: 'file:///x/clip.mp4' }] });
    mockDbCount = 1; // the row stays is_encrypted = 1 while trashed
    await expect(real.encryptedDataMayExist()).resolves.toBe(true);
  });
  it('true when a DB row says encrypted', async () => {
    mockDbCount = 2;
    await expect(real.encryptedDataMayExist()).resolves.toBe(true);
  });
  it('true (fail safe) when the database cannot answer', async () => {
    mockDbCount = 'throw';
    await expect(real.encryptedDataMayExist()).resolves.toBe(true);
  });
});

/**
 * 8.3.0 — after the migration every encrypted blob lives OUTSIDE the sandbox.
 * A key that looks missing while the whole library is out there must not be
 * replaced, so the external folders have to answer this probe too.
 */
describe('8.3.0 — encrypted data on the shared volume', () => {
  const EXTERNAL = 'file:///storage/emulated/0/.sys_data_01';

  it('true when the only encrypted file is in the external vault folder', async () => {
    mockAccess = true;
    mockExternalBase = EXTERNAL;
    mockDirs.set(`${EXTERNAL}/v`, { exists: true, items: [{ uri: `${EXTERNAL}/v/m_a.mrlv` }] });

    await expect(real.encryptedDataMayExist()).resolves.toBe(true);
  });

  it('true for an external encrypted photo thumb folder as well', async () => {
    mockAccess = true;
    mockExternalBase = EXTERNAL;
    mockDirs.set(`${EXTERNAL}/i`, { exists: true, items: [{ uri: `${EXTERNAL}/i/a.jpg.mrlc` }] });

    await expect(real.encryptedDataMayExist()).resolves.toBe(true);
  });

  it('false when nothing encrypted sits in the external folders either', async () => {
    mockAccess = true;
    mockExternalBase = EXTERNAL;
    mockDirs.set(`${EXTERNAL}/v`, { exists: true, items: [{ uri: `${EXTERNAL}/v/.nomedia` }] });

    await expect(real.encryptedDataMayExist()).resolves.toBe(false);
  });

  it('the external folders are ignored without the grant', async () => {
    mockAccess = false;
    mockExternalBase = EXTERNAL;
    mockDirs.set(`${EXTERNAL}/v`, { exists: true, items: [{ uri: `${EXTERNAL}/v/m_a.mrlv` }] });

    await expect(real.encryptedDataMayExist()).resolves.toBe(false);
  });

  it('fails safe (true) when the external folder cannot be listed', async () => {
    mockAccess = true;
    mockExternalBase = EXTERNAL;
    mockDirs.set(`${EXTERNAL}/v`, { exists: true, items: [] });
    mockUnreadable.add(`${EXTERNAL}/v`);

    await expect(real.encryptedDataMayExist()).resolves.toBe(true);
  });
});
