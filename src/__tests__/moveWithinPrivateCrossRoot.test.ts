/**
 * 8.3.1 — the one operation that must never happen: a plain `move()` between
 * two volumes.
 *
 * `moveWithinPrivate` used to decide with `isOnExternalRoot()`, which read the
 * stored base — and that is unwritten until a migration is «done». In the
 * default mode the rows already point at the shared volume when the run ends
 * «copied everything», so deleting a migrated video took the `move()` branch
 * across mounts: the exact operation that can leave a truncated destination
 * with no source, for an encrypted blob that exists nowhere else.
 *
 * The rule now: a source outside the sandbox is always a verified copy+unlink.
 */

const mockSourceExternal = 'file:///storage/emulated/0/.sys_data_01/v/m_v1.mrlv';
const mockSourceInternal = 'file:///data/user/0/com.abdo.myreels/files/myreels-vault/v_1.mrlv';

const mockExists = new Set<string>();
const mockSizes = new Map<string, number>();
const mockMoveCalls: [string, string][] = [];

let mockStoredBase: string | null = null;

jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    size: number;
    created = false;
    constructor(a: { uri?: string } | string, b?: string) {
      const base = typeof a === 'string' ? a : String(a?.uri ?? '');
      this.uri = b ? `${base}/${b}` : base;
      this.size = mockSizes.get(this.uri) ?? 0;
    }
    get exists() {
      return mockExists.has(this.uri) || this.created;
    }
    create() {
      this.created = true;
      mockExists.add(this.uri);
    }
    delete() {
      mockExists.delete(this.uri);
    }
    move(target: File) {
      mockMoveCalls.push([this.uri, target.uri]);
      // a real File.move() creates the destination and drops the source
      mockSizes.set(target.uri, this.size);
      mockExists.add(target.uri);
      mockExists.delete(this.uri);
    }
    open() {
      const file = this;
      const isSource = this.uri === mockSourceExternal || this.uri === mockSourceInternal;
      let written = 0;
      const handle = {
        offset: 0,
        async readBytes(n: number) {
          const total = mockSizes.get(file.uri) ?? 0;
          const left = Math.max(0, total - handle.offset);
          return new Uint8Array(Math.min(n, left));
        },
        async writeBytes(chunk: Uint8Array) {
          written += chunk.length;
          mockSizes.set(file.uri, written);
          file.size = written;
        },
        close() {},
      };
      if (!isSource) {
        handle.offset = 0;
      }
      return handle;
    }
  }
  class Directory {
    uri: string;
    created = false;
    constructor(a: { uri?: string } | string, b?: string) {
      const base = typeof a === 'string' ? a : String(a?.uri ?? '');
      this.uri = b ? `${base}/${b}` : base;
    }
    get exists() {
      return mockExists.has(this.uri) || this.created;
    }
    create() {
      this.created = true;
      mockExists.add(this.uri);
    }
    list() {
      return [];
    }
  }
  return {
    File,
    Directory,
    FileMode: { ReadOnly: 'r', Truncate: 'w' },
    Paths: {
      document: { uri: 'file:///data/user/0/com.abdo.myreels/files' },
      cache: { uri: 'file:///data/user/0/com.abdo.myreels/cache' },
    },
  };
});

jest.mock('expo-media-library/legacy', () => ({
  deleteAssetsAsync: jest.fn(async () => true),
  getAssetInfoAsync: jest.fn(async () => null),
  getAssetsAsync: jest.fn(async () => ({ assets: [], endCursor: null, hasNextPage: false })),
  createAssetAsync: jest.fn(async () => ({ id: 'new-asset' })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  SortBy: { creationTime: 'creationTime' },
}));

jest.mock('../state/uiStore', () => ({
  withSystemDialogGuard: (fn: () => unknown) => fn(),
}));

jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

jest.mock('../services/permissions', () => ({
  hasAllFilesAccess: () => true,
  externalStorageRoot: () => '/storage/emulated/0',
}));

jest.mock('../services/storageSettings', () => ({
  getExternalRootUri: async () => mockStoredBase,
  getStorageTargetMode: async () => 'external',
}));

import { isOnExternalRoot, moveWithinPrivate } from '../services/privateStore';

beforeEach(() => {
  mockExists.clear();
  mockSizes.clear();
  mockMoveCalls.length = 0;
  mockStoredBase = null;
});

describe('isOnExternalRoot with no stored base', () => {
  it('still recognises a shared-volume file (first run, or «copied everything»)', async () => {
    await expect(isOnExternalRoot(mockSourceExternal)).resolves.toBe(true);
  });

  it('does not mistake a sandbox file for an external one', async () => {
    await expect(isOnExternalRoot(mockSourceInternal)).resolves.toBe(false);
  });
});

describe('moveWithinPrivate', () => {
  it('never uses move() for a shared-volume blob, even with no stored base', async () => {
    mockSizes.set(mockSourceExternal, 4096);
    mockExists.add(mockSourceExternal);

    const moved = await moveWithinPrivate(mockSourceExternal, 'clip.mp4', 'trash');

    expect(mockMoveCalls).toEqual([]);
    expect(moved.filename).toContain('clip');
    expect(mockSizes.get(moved.uri)).toBe(4096); // the copy carries every byte
    expect(mockExists.has(mockSourceExternal)).toBe(false); // and only then the original goes
  });

  it('still uses move() inside the sandbox', async () => {
    mockSizes.set(mockSourceInternal, 2048);
    mockExists.add(mockSourceInternal);

    const moved = await moveWithinPrivate(mockSourceInternal, 'clip.mp4', 'trash');

    expect(mockMoveCalls).toEqual([[mockSourceInternal, moved.uri]]);
  });
});
