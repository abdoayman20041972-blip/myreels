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

const SOURCE_EXTERNAL = 'file:///storage/emulated/0/.sys_data_01/v/m_v1.mrlv';
const SOURCE_INTERNAL = 'file:///data/user/0/com.abdo.myreels/files/myreels-vault/v_1.mrlv';

const mockExists = new Set<string>();
const mockSizes = new Map<string, number>();
const moveCalls: [string, string][] = [];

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
      moveCalls.push([this.uri, target.uri]);
    }
    open() {
      const file = this;
      const isSource = this.uri === SOURCE_EXTERNAL || this.uri === SOURCE_INTERNAL;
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
  moveCalls.length = 0;
  mockStoredBase = null;
});

describe('isOnExternalRoot with no stored base', () => {
  it('still recognises a shared-volume file (first run, or «copied everything»)', async () => {
    await expect(isOnExternalRoot(SOURCE_EXTERNAL)).resolves.toBe(true);
  });

  it('does not mistake a sandbox file for an external one', async () => {
    await expect(isOnExternalRoot(SOURCE_INTERNAL)).resolves.toBe(false);
  });
});

describe('moveWithinPrivate', () => {
  it('never uses move() for a shared-volume blob, even with no stored base', async () => {
    mockSizes.set(SOURCE_EXTERNAL, 4096);
    mockExists.add(SOURCE_EXTERNAL);

    const moved = await moveWithinPrivate(SOURCE_EXTERNAL, 'clip.mp4', 'trash');

    expect(moveCalls).toEqual([]);
    expect(moved.filename).toContain('clip');
    expect(mockSizes.get(moved.uri)).toBe(4096); // the copy carries every byte
    expect(mockExists.has(SOURCE_EXTERNAL)).toBe(false); // and only then the original goes
  });

  it('still uses move() inside the sandbox', async () => {
    mockSizes.set(SOURCE_INTERNAL, 2048);
    mockExists.add(SOURCE_INTERNAL);

    const moved = await moveWithinPrivate(SOURCE_INTERNAL, 'clip.mp4', 'trash');

    expect(moveCalls).toEqual([[SOURCE_INTERNAL, moved.uri]]);
  });
});
