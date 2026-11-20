import {
  fetchGalleryPhotos,
  imageContentUri,
  importDocumentsToVault,
  importPhotosToVault,
  type PhotoPickAsset,
} from '../services/mediaVault';
import type { VideoPlayer } from 'expo-video';

/**
 * v3.6 regression — the v3.5 photo-import failure:
 * "تعذّر نقل الصور المختارة" with an all-blank picker grid.
 *
 * Both symptoms came from one call: MediaLibrary.getAssetInfoAsync() (the
 * picker loop AND the import resolved every photo through it, and on the
 * reporting device it threw for every single row). The v3.6 pipeline
 * addresses photos by their MediaStore CONTENT uri, built from the id the
 * listing already returned, and never touches getAssetInfoAsync.
 *
 * These tests run importPhotosToVault against a fake file system and the
 * REAL copy/verify/rollback logic:
 * - content-uri copies succeed and originals are batch-deleted,
 * - a dead content uri falls back to the asset's file:// path,
 * - getAssetInfoAsync is never called anywhere,
 * - a denied original-delete rolls the copies back.
 */

void (null as unknown as VideoPlayer); // keep the expo-video types honest

type FileEntry = { size: number };

const mockFsFiles = new Map<string, FileEntry>();
const mockCopyFailures = new Set<string>();
/** H-05 (تقرير المرحلة 6) — uris whose File.size THROWS even though the
 *  entry exists (content:// rows on some devices) — the size gate is off. */
const mockStatFailures = new Set<string>();
let mockDeleteFromGalleryImpl: (
  ids: string[],
) => Promise<{ deleted: string[]; survivors: string[] }> = async (ids) => ({
  deleted: ids,
  survivors: [],
});

jest.mock('expo-file-system', () => {
  class FakeFile {
    uri: string;
    constructor(arg1: unknown, arg2?: unknown) {
      if (arg2 != null) {
        const dir = arg1 as { uri: string };
        const name = arg2 as string;
        this.uri = `${dir.uri}/${name}`;
      } else {
        this.uri = arg1 as string;
      }
    }
    get exists(): boolean {
      return mockFsFiles.has(this.uri);
    }
    get name(): string {
      // Mirrors the real File API (used for the v4.2 .mrlc naming).
      return this.uri.slice(this.uri.lastIndexOf('/') + 1);
    }
    get size(): number {
      const entry = mockFsFiles.get(this.uri);
      if (mockStatFailures.has(this.uri)) {
        throw new Error(`EIO: stat ${this.uri}`);
      }
      if (!entry) {
        throw new Error(`ENOENT: ${this.uri}`);
      }
      return entry.size;
    }
    delete(): boolean {
      mockFsFiles.delete(this.uri);
      return true;
    }
    async copy(target: FakeFile): Promise<void> {
      if (mockCopyFailures.has(this.uri)) {
        throw new Error('copy failed');
      }
      const src = mockFsFiles.get(this.uri);
      if (!src) {
        throw new Error('source missing');
      }
      mockFsFiles.set(target.uri, { size: src.size });
    }
  }
  class FakeDirectory {
    uri: string;
    constructor(...parts: string[]) {
      this.uri = parts.join('/');
    }
    get exists(): boolean {
      return true;
    }
    create(): void {}
    *list(): Generator<never> {
      // never yields — the import does not list, it verifies targets
    }
  }
  return {
    Directory: FakeDirectory,
    File: FakeFile,
    Paths: { document: 'file:///docs' },
  };
});

jest.mock('expo-file-system/legacy', () => ({
  copyAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
    if (mockCopyFailures.has(from)) {
      throw new Error('copy failed');
    }
    const src = mockFsFiles.get(from);
    if (!src) {
      throw new Error('source missing');
    }
    mockFsFiles.set(to, { size: src.size });
  }),
}));

// The factory must be self-contained (jest hoists it above every const in
// this file), so the mock object is built inline and reached in tests via
// jest.requireMock.
jest.mock('expo-media-library/legacy', () => ({
  getAssetsAsync: jest.fn(async () => ({
    assets: [
      { id: '101', filename: 'a.jpg', uri: 'file:///storage/emulated/0/DCIM/a.jpg' },
      { id: '102', filename: 'b.jpg', uri: 'content://media/external/images/media/102' },
    ],
    endCursor: 'c1',
    hasNextPage: true,
  })),
  getAssetInfoAsync: jest.fn(async () => {
    throw new Error('must never be called');
  }),
  SortBy: { creationTime: 'creationTime' },
}));
const mockMediaLibrary = jest.requireMock('expo-media-library/legacy') as {
  getAssetsAsync: jest.Mock;
  getAssetInfoAsync: jest.Mock;
};

// H-05 — mediaVault probes an unverifiable copy's decodability through
// react-native's Image.getSize; the harness controls its outcome here.
// (Minimal RN stub: this suite's import graph needs NOTHING else from RN,
// and requireActual would pull unregistered TurboModules into node.)
jest.mock('react-native', () => ({
  Image: { getSize: jest.fn() },
}));
const mockImageGetSize = (jest.requireMock('react-native') as {
  Image: { getSize: jest.Mock };
}).Image.getSize;

jest.mock('../services/privateStore', () => ({
  deleteFromGalleryWithSurvivors: jest.fn((ids: string[]) => mockDeleteFromGalleryImpl(ids)),
  exportPrivateToGallery: jest.fn(async () => ({})),
}));

jest.mock('../state/uiStore', () => ({
  withSystemDialogGuard: (fn: () => unknown) => fn(),
}));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

// v4.2 — the crypto layer is stubbed: these tests pin the v3.6 copy/verify/
// rollback CONTRACT (plaintext names in the fake FS). Encryption itself is
// covered by the domain suite + the seal logic never drops a file.
jest.mock('../services/vaultCrypto', () => ({
  encryptVaultFileAt: jest.fn(async (uri: string) => uri),
  writeEncryptedThumb: jest.fn(async () => true),
  decryptToTempFile: jest.fn(async (uri: string) => uri),
  decryptToDataUri: jest.fn(async (uri: string) => uri),
  deleteTempFile: jest.fn(),
  evictDecryptedUri: jest.fn(), // v5.5 — decryptToDataUri cache eviction
  migrateVaultToEncrypted: jest.fn(async () => ({ encrypted: 0, failed: 0, skipped: 0 })),
  thumbUriFor: jest.fn((uri: string) => uri),
}));

function pick(id: string, overrides: Partial<PhotoPickAsset> = {}): PhotoPickAsset {
  return {
    id,
    filename: `${id}.jpg`,
    uri: imageContentUri(id),
    fileUri: `file:///storage/emulated/0/DCIM/${id}.jpg`,
    ...overrides,
  };
}

beforeEach(() => {
  mockFsFiles.clear();
  mockCopyFailures.clear();
  mockStatFailures.clear();
  mockDeleteFromGalleryImpl = async (ids: string[]) => ({ deleted: ids, survivors: [] });
  mockMediaLibrary.getAssetInfoAsync.mockClear();
  mockImageGetSize.mockReset();
});

describe('imageContentUri', () => {
  it('builds the MediaStore content address from the listing id', () => {
    expect(imageContentUri('4821')).toBe('content://media/external/images/media/4821');
  });
});

describe('fetchGalleryPhotos (v3.6)', () => {
  it('returns addressable uris per asset WITHOUT getAssetInfoAsync', async () => {
    const page = await fetchGalleryPhotos(60, null);
    expect(page.assets).toHaveLength(2);
    expect(page.assets[0]).toEqual({
      id: '101',
      filename: 'a.jpg',
      uri: 'content://media/external/images/media/101',
      fileUri: 'file:///storage/emulated/0/DCIM/a.jpg',
    });
    // asset 102's own uri is a content uri, not a file path -> no fallback
    expect(page.assets[1].fileUri).toBeNull();
    expect(mockMediaLibrary.getAssetInfoAsync).not.toHaveBeenCalled();
  });
});

describe('importPhotosToVault (v3.6)', () => {
  it('copies from the content uri and batch-deletes the originals', async () => {
    mockFsFiles.set('content://media/external/images/media/1', { size: 100 });
    mockFsFiles.set('content://media/external/images/media/2', { size: 200 });
    const deleted: string[][] = [];
    mockDeleteFromGalleryImpl = async (ids) => {
      deleted.push(ids);
      return { deleted: ids, survivors: [] };
    };

    const outcome = await importPhotosToVault([pick('1'), pick('2')]);

    expect(outcome).toMatchObject({ imported: 2, failed: 0, denied: false });
    expect(deleted).toEqual([['1', '2']]);
    // Verified copies landed in the vault, byte-sized like the originals.
    expect(mockFsFiles.get('file:///docs/myreels-vault-images/1.jpg')).toEqual({ size: 100 });
    expect(mockFsFiles.get('file:///docs/myreels-vault-images/2.jpg')).toEqual({ size: 200 });
    expect(mockMediaLibrary.getAssetInfoAsync).not.toHaveBeenCalled();
  });

  it('falls back to the file:// path when the content copy fails', async () => {
    mockCopyFailures.add('content://media/external/images/media/7');
    mockFsFiles.set('content://media/external/images/media/7', { size: 50 });
    mockFsFiles.set('file:///storage/emulated/0/DCIM/7.jpg', { size: 50 });

    const outcome = await importPhotosToVault([pick('7')]);

    expect(outcome.imported).toBe(1);
    expect(outcome.failed).toBe(0);
    expect(mockFsFiles.get('file:///docs/myreels-vault-images/7.jpg')).toEqual({ size: 50 });
  });

  it('counts a photo as failed only when BOTH uris fail to copy', async () => {
    mockCopyFailures.add('content://media/external/images/media/9');
    mockCopyFailures.add('file:///storage/emulated/0/DCIM/9.jpg');
    mockFsFiles.set('content://media/external/images/media/9', { size: 10 });
    mockFsFiles.set('file:///storage/emulated/0/DCIM/9.jpg', { size: 10 });

    const outcome = await importPhotosToVault([pick('9')]);

    expect(outcome.imported).toBe(0);
    expect(outcome.failed).toBe(1);
  });

  it('rolls every copy back when the original-delete is denied', async () => {
    mockFsFiles.set('content://media/external/images/media/4', { size: 40 });
    mockDeleteFromGalleryImpl = async (ids: string[]) => ({ deleted: [] as string[], survivors: ids });

    const outcome = await importPhotosToVault([pick('4')]);

    expect(outcome.denied).toBe(true);
    expect(outcome.imported).toBe(0);
    // The vault copy was rolled back — nothing half-private survives.
    expect(mockFsFiles.has('file:///docs/myreels-vault-images/4.jpg')).toBe(false);
  });
});

describe('importPhotosToVault (v5.7 — partial original-delete)', () => {
  it('keeps the copies of deleted originals and rolls back only the survivors', async () => {
    mockFsFiles.set('content://media/external/images/media/21', { size: 210 });
    mockFsFiles.set('content://media/external/images/media/22', { size: 220 });
    // The native delete died midway: 21's original is gone, 22's survived.
    mockDeleteFromGalleryImpl = async (ids: string[]) => ({
      deleted: ids.filter((id) => id === '21'),
      survivors: ids.filter((id) => id === '22'),
    });

    const outcome = await importPhotosToVault([pick('21'), pick('22')]);

    expect(outcome.imported).toBe(1);
    expect(outcome.failed).toBe(1);
    expect(outcome.denied).toBe(false);
    // 21's copy SURVIVED as an imported vault entry (its original is gone —
    // deleting the copy would destroy the only remaining photo).
    expect(mockFsFiles.has('file:///docs/myreels-vault-images/21.jpg')).toBe(true);
    // 22's copy was rolled back — the original stayed in the gallery.
    expect(mockFsFiles.has('file:///docs/myreels-vault-images/22.jpg')).toBe(false);
  });
});

describe('importPhotosToVault (H-05 — unverifiable source size)', () => {
  it('a failed decode probe rejects the copy and NEVER deletes the original', async () => {
    // content:// row whose stat THROWS → expectedBytes = null → the byte
    // gate is off; the copy is corrupt and the decode probe must catch it
    // BEFORE the gallery original is put up for deletion.
    mockStatFailures.add('content://media/external/images/media/31');
    mockFsFiles.set('content://media/external/images/media/31', { size: 310 });
    mockImageGetSize.mockImplementation((_uri, _ok, fail) => fail(new Error('corrupt image')));
    const deleted: string[][] = [];
    mockDeleteFromGalleryImpl = async (ids: string[]) => {
      deleted.push(ids);
      return { deleted: ids, survivors: [] };
    };

    const outcome = await importPhotosToVault([pick('31', { fileUri: null })]);

    expect(outcome.imported).toBe(0);
    expect(outcome.failed).toBe(1);
    // The gallery original was never put up for deletion.
    expect(deleted).toEqual([]);
    // The truncated copy was rolled back too.
    expect(mockFsFiles.has('file:///docs/myreels-vault-images/31.jpg')).toBe(false);
  });

  it('a SOUND decode probe (dimensions readable) lets the verified import proceed', async () => {
    mockStatFailures.add('content://media/external/images/media/32');
    mockFsFiles.set('content://media/external/images/media/32', { size: 320 });
    mockImageGetSize.mockImplementation((_uri, ok) => ok(480, 640));
    const deleted: string[][] = [];
    mockDeleteFromGalleryImpl = async (ids: string[]) => {
      deleted.push(ids);
      return { deleted: ids, survivors: [] };
    };

    const outcome = await importPhotosToVault([pick('32', { fileUri: null })]);

    expect(outcome.imported).toBe(1);
    expect(outcome.failed).toBe(0);
    // The probe examined the vault COPY (not the gallery original).
    expect(mockImageGetSize).toHaveBeenCalledWith(
      'file:///docs/myreels-vault-images/32.jpg',
      expect.any(Function),
      expect.any(Function),
    );
    expect(deleted).toEqual([['32']]);
  });
});

describe('importDocumentsToVault (H-17 — honest originalsKept)', () => {
  it('a FAILED non-media copy is not counted as a kept original', async () => {
    // SAF-only provider (no MediaStore id) + a copy that fails.
    mockCopyFailures.add('content://com.android.providers.downloads/1/report.pdf');
    mockFsFiles.set('content://com.android.providers.downloads/1/report.pdf', { size: 50 });

    const outcome = await importDocumentsToVault([
      { uri: 'content://com.android.providers.downloads/1/report.pdf', name: 'report.pdf', size: 50 },
    ]);

    expect(outcome.imported).toBe(0);
    expect(outcome.failed).toBe(1);
    expect(outcome.originalsKept).toBe(0);
  });

  it('two non-media picks where one fails: originalsKept counts only the landed copy', async () => {
    mockCopyFailures.add('content://com.android.providers.downloads/2/broken.txt');
    mockFsFiles.set('content://com.android.providers.downloads/2/broken.txt', { size: 10 });
    mockFsFiles.set('content://com.android.providers.downloads/3/ok.txt', { size: 30 });

    const outcome = await importDocumentsToVault([
      { uri: 'content://com.android.providers.downloads/2/broken.txt', name: 'broken.txt', size: 10 },
      { uri: 'content://com.android.providers.downloads/3/ok.txt', name: 'ok.txt', size: 30 },
    ]);

    expect(outcome.imported).toBe(1);
    expect(outcome.failed).toBe(1);
    expect(outcome.originalsKept).toBe(1);
  });

  it('successful non-media imports count their kept originals normally', async () => {
    mockFsFiles.set('content://com.android.providers.downloads/4/a.txt', { size: 10 });
    mockFsFiles.set('content://com.android.providers.downloads/5/b.txt', { size: 20 });

    const outcome = await importDocumentsToVault([
      { uri: 'content://com.android.providers.downloads/4/a.txt', name: 'a.txt', size: 10 },
      { uri: 'content://com.android.providers.downloads/5/b.txt', name: 'b.txt', size: 20 },
    ]);

    expect(outcome.imported).toBe(2);
    expect(outcome.originalsKept).toBe(2);
  });
});
