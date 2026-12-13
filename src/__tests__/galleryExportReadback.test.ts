/**
 * M3 (review) — exporting a private file back into the gallery must PROVE the
 * new asset before anything deletes the sandbox copy.
 *
 * The old shape: createAssetAsync → relink the row → delete the sandbox file,
 * with nothing read back. A half-written or empty MediaStore entry left the
 * user with a broken gallery item and no original (this app has already lost
 * his videos once to an encryption change; a create call is not proof).
 *
 * The contract pinned here:
 *  - the created asset is read back out of MediaStore and its size compared
 *    with the file that was exported;
 *  - a match returns the asset info and nothing else changes;
 *  - a mismatch / unreadable asset / unknown source size THROWS, the created
 *    asset is never deleted (a duplicate is recoverable, a missing original
 *    is not), and the caller keeps its sandbox file;
 *  - mediaVault's gallery export drops its plaintext temp ONLY after a
 *    verified export — on failure the temp stays for the age-gated sweep.
 */

import { exportPrivateToGallery, localFileSize } from '../services/privateStore';
import { exportVaultEntryToGallery } from '../services/mediaVault';

type FileEntry = { size: number };

const mockFiles = new Map<string, FileEntry>();

const SOURCE = 'file:///docs/myreels-vault/movie.mp4';
const ASSET_LOCAL = 'file:///storage/emulated/0/DCIM/asset-1.mp4';
const TEMP = 'file:///cache/myreels-vault-tmp/myreels-tmp-1-movie.mp4';

jest.mock('expo-file-system', () => {
  class FakeFile {
    uri: string;
    constructor(arg1: unknown, arg2?: unknown) {
      if (arg2 != null) {
        const dir = arg1 as { uri: string };
        this.uri = `${dir.uri}/${String(arg2)}`;
      } else {
        this.uri = arg1 as string;
      }
    }
    get exists(): boolean {
      return mockFiles.has(this.uri);
    }
    get name(): string {
      return this.uri.slice(this.uri.lastIndexOf('/') + 1);
    }
    get size(): number {
      const entry = mockFiles.get(this.uri);
      if (!entry) {
        throw new Error(`ENOENT: ${this.uri}`);
      }
      return entry.size;
    }
    get modificationTime(): number {
      return 0;
    }
    get creationTime(): number {
      return 0;
    }
    async bytes(): Promise<Uint8Array> {
      throw new Error('unused in this suite');
    }
    async write(): Promise<void> {
      throw new Error('unused in this suite');
    }
    copy(): void {
      throw new Error('unused in this suite');
    }
    move(): void {
      throw new Error('unused in this suite');
    }
    delete(): boolean {
      return mockFiles.delete(this.uri);
    }
  }
  class FakeDirectory {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = parts
        .map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri))
        .join('/');
    }
    get exists(): boolean {
      return false;
    }
    create(): void {
      /* nothing on disk in this suite */
    }
    list(): unknown[] {
      return [];
    }
  }
  return {
    File: FakeFile,
    Directory: FakeDirectory,
    Paths: { document: 'file:///docs', cache: 'file:///cache' },
  };
});

jest.mock('expo-media-library/legacy', () => ({
  createAssetAsync: jest.fn(async () => ({ id: 'asset-1', uri: 'content://media/external/video/asset-1' })),
  getAssetInfoAsync: jest.fn(async () => ({
    id: 'asset-1',
    uri: 'content://media/external/video/asset-1',
    localUri: 'file:///storage/emulated/0/DCIM/asset-1.mp4',
  })),
  deleteAssetsAsync: jest.fn(async () => true),
  getAssetsAsync: jest.fn(async () => ({ assets: [], endCursor: null, hasNextPage: false })),
  SortBy: { creationTime: 'creationTime' },
}));

jest.mock('../state/uiStore', () => ({
  withSystemDialogGuard: (fn: () => unknown) => fn(),
}));

jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

// mediaVault's decrypt/temp plumbing is stubbed; the export verification
// itself runs for real through privateStore.
jest.mock('../services/vaultCrypto', () => ({
  decryptToTempFile: jest.fn(async () => 'file:///cache/myreels-vault-tmp/myreels-tmp-1-movie.mp4'),
  deleteTempFile: jest.fn(),
  decryptToDataUri: jest.fn(async (uri: string) => uri),
  evictDecryptedUri: jest.fn(),
  encryptVaultFileAt: jest.fn(async (uri: string) => uri),
  writeEncryptedThumb: jest.fn(async () => true),
  migrateVaultToEncrypted: jest.fn(async () => ({ encrypted: 0, failed: 0, skipped: 0 })),
  thumbUriFor: jest.fn((uri: string) => uri),
}));

jest.mock('expo-video', () => ({ createVideoPlayer: jest.fn() }));

const mockMediaLibrary = jest.requireMock('expo-media-library/legacy') as {
  createAssetAsync: jest.Mock;
  getAssetInfoAsync: jest.Mock;
  deleteAssetsAsync: jest.Mock;
};
const mockVaultCrypto = jest.requireMock('../services/vaultCrypto') as {
  deleteTempFile: jest.Mock;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  mockFiles.set(SOURCE, { size: 5000 });
  mockFiles.set(ASSET_LOCAL, { size: 5000 });
  mockMediaLibrary.createAssetAsync.mockResolvedValue({
    id: 'asset-1',
    uri: 'content://media/external/video/asset-1',
  });
  mockMediaLibrary.getAssetInfoAsync.mockResolvedValue({
    id: 'asset-1',
    uri: 'content://media/external/video/asset-1',
    localUri: ASSET_LOCAL,
  });
});

describe('M3: the created gallery asset is read back before anything is deleted', () => {
  it('a matching read-back returns the asset info', async () => {
    const info = await exportPrivateToGallery(SOURCE);

    expect(info.id).toBe('asset-1');
    expect(mockMediaLibrary.getAssetInfoAsync).toHaveBeenCalledWith('asset-1');
    // Nothing was deleted on the way out.
    expect(mockMediaLibrary.deleteAssetsAsync).not.toHaveBeenCalled();
    expect(mockFiles.has(SOURCE)).toBe(true);
  });

  it('a SHORT asset throws and the source file survives', async () => {
    mockFiles.set(ASSET_LOCAL, { size: 4000 });

    await expect(exportPrivateToGallery(SOURCE)).rejects.toThrow(
      'gallery export unverified: size mismatch (asset 4000, source 5000)',
    );
    // The truncated asset is left in the gallery (a duplicate beats a hole)
    // and the only real copy is untouched.
    expect(mockFiles.has(SOURCE)).toBe(true);
    expect(mockMediaLibrary.deleteAssetsAsync).not.toHaveBeenCalled();
  });

  it('an asset with no readable size throws instead of being trusted', async () => {
    mockMediaLibrary.getAssetInfoAsync.mockRejectedValue(new Error('EXIF read failed'));
    // createAssetAsync's own uri is a content:// address: no size to read.

    await expect(exportPrivateToGallery(SOURCE)).rejects.toThrow(
      'gallery export unverified: asset size unreadable',
    );
    expect(mockFiles.has(SOURCE)).toBe(true);
  });

  it('an unknown SOURCE size throws instead of being trusted', async () => {
    mockFiles.delete(SOURCE);

    await expect(exportPrivateToGallery(SOURCE)).rejects.toThrow(
      'gallery export unverified: source size unknown',
    );
  });

  it('localFileSize reads a real size and answers null for anything else', () => {
    expect(localFileSize(SOURCE)).toBe(5000);
    expect(localFileSize('file:///nowhere.mp4')).toBeNull();
    mockFiles.set('file:///empty.mp4', { size: 0 });
    expect(localFileSize('file:///empty.mp4')).toBeNull();
  });
});

describe('M3: mediaVault keeps its plaintext temp when the export is unverified', () => {
  it('a verified export drops the temp', async () => {
    mockFiles.set(TEMP, { size: 5000 });

    await expect(exportVaultEntryToGallery('file:///docs/myreels-vault/a.mrlc')).resolves.toBe(
      true,
    );
    expect(mockVaultCrypto.deleteTempFile).toHaveBeenCalledWith(TEMP);
  });

  it('a failed read-back keeps the temp for the sweep and reports failure', async () => {
    mockFiles.set(TEMP, { size: 5000 });
    mockFiles.set(ASSET_LOCAL, { size: 10 });

    await expect(exportVaultEntryToGallery('file:///docs/myreels-vault/a.mrlc')).resolves.toBe(
      false,
    );
    expect(mockVaultCrypto.deleteTempFile).not.toHaveBeenCalled();
  });
});
