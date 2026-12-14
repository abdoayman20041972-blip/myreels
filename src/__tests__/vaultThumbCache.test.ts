/**
 * 8.2.0 — the prepared plaintext thumbnail cache for «الصور الخاصة».
 *
 * It is the one place in the vault where plaintext may reach the disk, so the
 * rules are pinned here: it is OFF by default, a wipe leaves nothing behind,
 * and only the small JPEG the grid already rendered is ever stored.
 */
import {
  getCachedVaultThumb,
  isVaultThumbDiskCacheEnabled,
  putCachedVaultThumb,
  resetVaultThumbCacheForTests,
  setVaultThumbDiskCacheEnabled,
  wipeVaultThumbDiskCache,
} from '@/services/vaultThumbCache';

jest.mock('@/ui/errorLog', () => ({ appendErrorLog: jest.fn() }));
jest.mock('@/services/videoCrypto', () => ({ onForceWipe: jest.fn() }));

// A tiny in-memory filesystem for the cache directory.
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => {
  class FakeFile {
    uri: string;
    name: string;
    constructor(parent: unknown, name: string) {
      const dirUri = typeof parent === 'string' ? parent : (parent as FakeFile).uri;
      this.name = name;
      this.uri = `${dirUri}/${name}`;
    }
    get exists(): boolean {
      return mockFiles.has(this.uri);
    }
    delete(): void {
      mockFiles.delete(this.uri);
    }
    async write(): Promise<void> {
      mockFiles.set(this.uri, 'x');
    }
    async move(target: FakeFile): Promise<void> {
      mockFiles.set(target.uri, 'x');
      mockFiles.delete(this.uri);
    }
  }
  class FakeDirectory {
    uri: string;
    constructor(parent: unknown, name: string) {
      const dirUri = typeof parent === 'string' ? parent : (parent as FakeFile).uri;
      this.uri = `${dirUri}/${name}`;
    }
    get exists(): boolean {
      return [...mockFiles.keys()].some((key) => key.startsWith(this.uri));
    }
    create(): void {}
    delete(): void {
      for (const key of [...mockFiles.keys()]) {
        if (key.startsWith(this.uri)) {
          mockFiles.delete(key);
        }
      }
    }
  }
  return { File: FakeFile, Directory: FakeDirectory, Paths: { cache: 'file:///cache' } };
});

beforeEach(() => {
  mockFiles.clear();
  resetVaultThumbCacheForTests();
});

describe('vaultThumbCache', () => {
  it('is OFF by default: nothing is read or written', async () => {
    expect(isVaultThumbDiskCacheEnabled()).toBe(false);
    expect(getCachedVaultThumb('/vault/photos/a.jpg.mrlc')).toBeNull();
    await expect(putCachedVaultThumb('/vault/photos/a.jpg.mrlc', 'data:image/jpeg;base64,AAAA')).resolves.toBe(
      false,
    );
    expect(mockFiles.size).toBe(0);
  });

  it('stores and returns the small JPEG when it is turned on', async () => {
    setVaultThumbDiskCacheEnabled(true);
    await expect(
      putCachedVaultThumb('/vault/photos/a.jpg.mrlc', 'data:image/jpeg;base64,AAAA'),
    ).resolves.toBe(true);
    const cached = getCachedVaultThumb('/vault/photos/a.jpg.mrlc');
    expect(cached).not.toBeNull();
    expect(cached).toContain('a.jpg.mrlc');
  });

  it('a wipe leaves nothing behind', async () => {
    setVaultThumbDiskCacheEnabled(true);
    await putCachedVaultThumb('/vault/photos/a.jpg.mrlc', 'data:image/jpeg;base64,AAAA');
    wipeVaultThumbDiskCache();
    expect(getCachedVaultThumb('/vault/photos/a.jpg.mrlc')).toBeNull();
    expect(mockFiles.size).toBe(0);
  });

  it('turning the flag off wipes what was cached', async () => {
    setVaultThumbDiskCacheEnabled(true);
    await putCachedVaultThumb('/vault/photos/a.jpg.mrlc', 'data:image/jpeg;base64,AAAA');
    setVaultThumbDiskCacheEnabled(false);
    expect(mockFiles.size).toBe(0);
    expect(getCachedVaultThumb('/vault/photos/a.jpg.mrlc')).toBeNull();
  });
});
