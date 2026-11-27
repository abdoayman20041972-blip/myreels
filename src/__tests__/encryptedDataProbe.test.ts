/** 8.0.0 Phase 2 (F1) — the probe behind the master-key guard fails SAFE. */
const mockDirs = new Map<string, { exists: boolean; items: { uri: string }[] }>();
let mockDbCount: number | 'throw' = 0;

jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
  }
  class Directory {
    name: string;
    constructor(_base: unknown, name: string) {
      this.name = name;
    }
    get exists() {
      return mockDirs.get(this.name)?.exists ?? false;
    }
    list() {
      const d = mockDirs.get(this.name);
      if (!d) {
        return [];
      }
      return d.items.map((i) => Object.assign(new File(i.uri), i));
    }
  }
  return { File, Directory, Paths: { document: 'doc' } };
});
jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({
    getFirstAsync: async () => {
      if (mockDbCount === 'throw') {
        throw new Error('db down');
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
