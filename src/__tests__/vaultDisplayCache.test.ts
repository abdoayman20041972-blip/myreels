import {
  decryptToDisplayUri,
  decryptToTempFile,
  encryptBytes,
  evictDecryptedUri,
  purgeViewerDisplayCache,
  sweepVaultTempFiles,
} from '../services/vaultCrypto';
import { DOWNSAMPLE_THRESHOLD_BYTES } from '../domain/decryptedCache';

/**
 * H-08 / H-10 (تقرير المرحلة 6) — the display-cache generation counter and
 * the dedicated vault temp dir, through the REAL crypto service on a fake
 * file system.
 *
 * - H-08: a purge that lands while a display render is still in flight must
 *   REJECT that caller and delete the rendered plaintext, instead of letting
 *   the late promise repopulate the just-wiped cache.
 * - H-10: decrypted temp files live in cache/myreels-vault-tmp (not the
 *   cache root), get a full wipe at boot (age 0) and an age-gated sweep
 *   (5 min) on backgrounding; legacy myreels-tmp-* leftovers in the cache
 *   root are swept too, and unrelated cache files stay untouched.
 */

type FsEntry = { bytes: Uint8Array; mtime: number };
const mockFsFiles = new Map<string, FsEntry>();
const mockFsDirs = new Set<string>(['file:///cache', 'file:///docs']);

jest.mock('expo-file-system', () => {
  class FakeFile {
    uri: string;
    constructor(arg1: unknown, arg2?: unknown) {
      this.uri =
        arg2 != null
          ? `${(arg1 as { uri: string }).uri}/${arg2 as string}`
          : (arg1 as string);
    }
    get name(): string {
      return this.uri.slice(this.uri.lastIndexOf('/') + 1);
    }
    get exists(): boolean {
      return mockFsFiles.has(this.uri);
    }
    get size(): number {
      const entry = mockFsFiles.get(this.uri);
      if (!entry) {
        throw new Error(`ENOENT: ${this.uri}`);
      }
      return entry.bytes.length;
    }
    get modificationTime(): number {
      return mockFsFiles.get(this.uri)?.mtime ?? 0;
    }
    get creationTime(): number {
      return mockFsFiles.get(this.uri)?.mtime ?? 0;
    }
    delete(): boolean {
      mockFsFiles.delete(this.uri);
      return true;
    }
    async bytes(): Promise<Uint8Array> {
      const entry = mockFsFiles.get(this.uri);
      if (!entry) {
        throw new Error(`ENOENT: ${this.uri}`);
      }
      return entry.bytes;
    }
    async write(data: Uint8Array): Promise<void> {
      mockFsFiles.set(this.uri, { bytes: data, mtime: Date.now() });
    }
    async copy(target: FakeFile): Promise<void> {
      const src = mockFsFiles.get(this.uri);
      if (!src) {
        throw new Error('source missing');
      }
      mockFsFiles.set(target.uri, { bytes: src.bytes, mtime: Date.now() });
    }
    async move(target: FakeFile): Promise<void> {
      const src = mockFsFiles.get(this.uri);
      if (!src) {
        throw new Error('source missing');
      }
      mockFsFiles.delete(this.uri);
      mockFsFiles.set(target.uri, { bytes: src.bytes, mtime: Date.now() });
    }
  }
  class FakeDirectory {
    uri: string;
    constructor(...parts: string[]) {
      this.uri = parts.join('/');
    }
    get exists(): boolean {
      return mockFsDirs.has(this.uri);
    }
    create(): void {
      mockFsDirs.add(this.uri);
    }
    delete(): void {
      for (const uri of Array.from(mockFsFiles.keys())) {
        if (uri.startsWith(`${this.uri}/`)) {
          mockFsFiles.delete(uri);
        }
      }
      mockFsDirs.delete(this.uri);
    }
    /** DIRECT children only (like the real Directory.list). */
    *list(): Generator<FakeFile> {
      const prefix = `${this.uri}/`;
      for (const uri of Array.from(mockFsFiles.keys())) {
        const rest = uri.slice(prefix.length);
        if (uri.startsWith(prefix) && !rest.includes('/')) {
          yield new FakeFile(uri);
        }
      }
    }
  }
  return {
    Directory: FakeDirectory,
    File: FakeFile,
    Paths: { cache: 'file:///cache', document: 'file:///docs' },
  };
});

const mockManipulate = (jest.requireMock('expo-image-manipulator') as {
  manipulateAsync: jest.Mock;
}).manipulateAsync;

/** Seeds a real AES-GCM-sealed vault entry of `sizeBytes` plaintext. */
async function seedVaultEntry(uri: string, sizeBytes: number): Promise<void> {
  const sealed = await encryptBytes(new Uint8Array(sizeBytes));
  mockFsFiles.set(uri, { bytes: sealed, mtime: Date.now() });
}

function filesUnder(prefix: string): string[] {
  return Array.from(mockFsFiles.keys()).filter((u) => u.startsWith(prefix));
}

beforeEach(() => {
  purgeViewerDisplayCache();
  mockFsFiles.clear();
  mockFsDirs.clear();
  mockFsDirs.add('file:///cache');
  mockFsDirs.add('file:///docs');
  // Default manipulator behavior: produce a NEW file (like the native one).
  mockManipulate.mockReset();
  mockManipulate.mockImplementation(async (uri: string) => {
    const src = mockFsFiles.get(uri);
    const outUri = `${uri}.resized`;
    mockFsFiles.set(outUri, {
      bytes: src ? src.bytes : new Uint8Array([9]),
      mtime: Date.now(),
    });
    return { uri: outUri, width: 120, height: 160 };
  });
});

describe('H-08: the display-cache generation counter', () => {
  it('a purge during an in-flight render rejects the caller and leaves NO plaintext behind', async () => {
    const entryUri = 'file:///docs/myreels-vault-images/big.jpg.mrlc';
    await seedVaultEntry(entryUri, DOWNSAMPLE_THRESHOLD_BYTES + 100_000);
    let release!: (v: { uri: string; width: number; height: number }) => void;
    mockManipulate.mockImplementationOnce((uri: string) => {
      // The "native" render writes its output eagerly but resolves LATE.
      mockFsFiles.set(`${uri}.resized`, {
        bytes: new Uint8Array([1, 2, 3]),
        mtime: Date.now(),
      });
      return new Promise((resolve) => {
        release = resolve;
      });
    });

    const pending = decryptToDisplayUri(entryUri, 1080);
    // Let the render reach the (paused) manipulator.
    await new Promise((resolve) => setImmediate(resolve));
    // The wipe lands mid-render (viewer closed / app backgrounded).
    purgeViewerDisplayCache();
    release({ uri: 'file:///cache/viewer-display/late.resized', width: 1, height: 1 });

    await expect(pending).rejects.toThrow('display cache purged');
    // Nothing plaintext survives under the display dir.
    expect(filesUnder('file:///cache/viewer-display')).toEqual([]);
  });

  it('a render that completes AFTER a purge repopulates nothing (cache stays empty until a fresh call)', async () => {
    const entryUri = 'file:///docs/myreels-vault-images/big2.jpg.mrlc';
    await seedVaultEntry(entryUri, DOWNSAMPLE_THRESHOLD_BYTES + 100_000);
    // Normal (fast) render, then a purge, then a FRESH call re-renders.
    const first = await decryptToDisplayUri(entryUri, 1080);
    expect(mockFsFiles.has(first)).toBe(true);
    purgeViewerDisplayCache();
    expect(filesUnder('file:///cache/viewer-display')).toEqual([]);
    const second = await decryptToDisplayUri(entryUri, 1080);
    expect(mockFsFiles.has(second)).toBe(true);
    expect(second).not.toBe(first); // a fresh render, not a resurrected path
  });
});

describe('H-10: the dedicated vault temp dir + sweeps', () => {
  it('decryptToTempFile writes inside myreels-vault-tmp, not the cache root', async () => {
    const entryUri = 'file:///docs/myreels-vault-files/notes.pdf.mrlc';
    await seedVaultEntry(entryUri, 64);

    const tempUri = await decryptToTempFile(entryUri);

    expect(tempUri.startsWith('file:///cache/myreels-vault-tmp/')).toBe(true);
    expect(tempUri.includes('notes.pdf')).toBe(true);
    expect(mockFsFiles.has(tempUri)).toBe(true);
  });

  it('the boot sweep (age 0) wipes vault temps AND legacy myreels-tmp-* leftovers — nothing else', async () => {
    const entryUri = 'file:///docs/myreels-vault-files/old.pdf.mrlc';
    await seedVaultEntry(entryUri, 64);
    const tempUri = await decryptToTempFile(entryUri);
    // A crash leftover from a PRE-fix version: directly in the cache root.
    mockFsFiles.set('file:///cache/myreels-tmp-999-crash.jpg', {
      bytes: new Uint8Array([1]),
      mtime: Date.now() - 60_000,
    });
    // Unrelated cache files must survive.
    mockFsFiles.set('file:///cache/other-cache-file.bin', {
      bytes: new Uint8Array([1]),
      mtime: Date.now() - 60_000,
    });

    sweepVaultTempFiles(0);

    expect(mockFsFiles.has(tempUri)).toBe(false);
    expect(mockFsFiles.has('file:///cache/myreels-tmp-999-crash.jpg')).toBe(false);
    expect(mockFsFiles.has('file:///cache/other-cache-file.bin')).toBe(true);
  });

  it('the age-gated sweep keeps FRESH temps (in-flight share) and removes stale ones', async () => {
    const entryUri = 'file:///docs/myreels-vault-files/fresh.pdf.mrlc';
    await seedVaultEntry(entryUri, 64);
    const freshUri = await decryptToTempFile(entryUri); // mtime = now
    mockFsDirs.add('file:///cache/myreels-vault-tmp');
    const staleUri = 'file:///cache/myreels-vault-tmp/myreels-tmp-1-stale.txt';
    mockFsFiles.set(staleUri, {
      bytes: new Uint8Array([1]),
      mtime: Date.now() - 6 * 60_000,
    });

    sweepVaultTempFiles(); // 5-minute default

    expect(mockFsFiles.has(freshUri)).toBe(true);
    expect(mockFsFiles.has(staleUri)).toBe(false);
  });

  it('the sweep is a no-op when the temp dir does not exist', () => {
    expect(() => sweepVaultTempFiles(0)).not.toThrow();
    expect(mockFsFiles.size).toBe(0);
  });
});

describe('H-14: the display cache key includes the target width', () => {
  it('480px and 1080px renders of the same entry are SEPARATE files', async () => {
    const entryUri = 'file:///docs/myreels-vault-images/dual.jpg.mrlc';
    await seedVaultEntry(entryUri, DOWNSAMPLE_THRESHOLD_BYTES + 100_000);
    let renderCount = 0;
    mockManipulate.mockImplementation(async (uri: string) => {
      renderCount += 1;
      const outUri = `${uri}.resized${renderCount}`;
      mockFsFiles.set(outUri, { bytes: new Uint8Array([1]), mtime: Date.now() });
      return { uri: outUri, width: 100, height: 100 };
    });

    const thumb = await decryptToDisplayUri(entryUri, 480);
    const full = await decryptToDisplayUri(entryUri, 1080);

    expect(thumb).not.toBe(full);
    expect(mockFsFiles.has(thumb)).toBe(true);
    expect(mockFsFiles.has(full)).toBe(true);
    // Repeating a width is a cache HIT (no third render).
    const thumbAgain = await decryptToDisplayUri(entryUri, 480);
    expect(thumbAgain).toBe(thumb);
    expect(renderCount).toBe(2);
  });

  it('evicting the entry drops EVERY cached width (and the data-URI entry)', async () => {
    const entryUri = 'file:///docs/myreels-vault-images/evict.jpg.mrlc';
    await seedVaultEntry(entryUri, DOWNSAMPLE_THRESHOLD_BYTES + 100_000);
    const thumb = await decryptToDisplayUri(entryUri, 480);
    const full = await decryptToDisplayUri(entryUri, 1080);

    evictDecryptedUri(entryUri);

    expect(mockFsFiles.has(thumb)).toBe(false);
    expect(mockFsFiles.has(full)).toBe(false);
    // A fresh render after the eviction produces a NEW file (no resurrection).
    const fresh = await decryptToDisplayUri(entryUri, 1080);
    expect(mockFsFiles.has(fresh)).toBe(true);
    expect(fresh).not.toBe(full);
  });
});
