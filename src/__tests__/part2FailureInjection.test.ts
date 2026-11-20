/**
 * PART-2 audit tests (Phase 7 — failure injection, handoff item 3).
 *
 * The vault SEAL path (encryptVaultFileAt) runs write-temp → verify-magic →
 * move → delete-original. This suite injects failures at each step and pins:
 *  - a mid-write failure (ENOSPC shape) rejects AND leaves NO .tmp behind,
 *    so a retry can start clean (the graceful-kill story);
 *  - a corrupted header (verify fails) rejects AND deletes the temp;
 *  - an interrupted earlier run's FINAL ciphertext is never overwritten;
 *  - a successful seal produces a magic-prefixed target, removes the source
 *    and leaves no temp;
 *  - listVaultEntries never surfaces .tmp / thumb mockFiles as entries (a
 *    process-death leftover must not become a phantom row — see A-26);
 *  - sweepVaultTempFiles' CURRENT scope: cache-dir temps are swept, vault-dir
 *    .tmp leftovers are NOT (documents finding A-26; update this test when
 *    the sweep is extended).
 *
 * The crypto layer runs FOR REAL (@noble AES-256-GCM through the global
 * expo-secure-store / expo-crypto stubs) — only the file system is faked.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { encryptVaultFileAt, sweepVaultTempFiles } from '../services/vaultCrypto';
import { listVaultEntries } from '../services/mediaVault';
import { MAX_ENCRYPT_BYTES, VAULT_MAGIC, hasVaultMagic } from '../domain/vaultCrypto';

const DAY_MS = 24 * 60 * 60 * 1000;

type FsEntry = {
  bytes?: Uint8Array;
  size: number;
  modificationTime?: number;
};

const mockFiles = new Map<string, FsEntry>();
const mockWriteFailures = new Set<string>();
const mockCorruptReads = new Set<string>();

function put(uri: string, entry: FsEntry): void {
  mockFiles.set(uri, entry);
}

jest.mock('expo-file-system', () => {
  class FakeFile {
    uri: string;
    constructor(arg1: unknown, arg2?: unknown) {
      if (arg2 != null) {
        // Supports BOTH real-API shapes: new File(Directory, name) and
        // new File(dirUriString, name).
        const base = typeof arg1 === 'string' ? arg1 : (arg1 as { uri: string }).uri;
        this.uri = `${base}/${String(arg2)}`;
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
    get modificationTime(): number | undefined {
      return mockFiles.get(this.uri)?.modificationTime;
    }
    get creationTime(): number | undefined {
      return mockFiles.get(this.uri)?.modificationTime;
    }
    async bytes(): Promise<Uint8Array> {
      const entry = mockFiles.get(this.uri);
      if (!entry?.bytes) {
        throw new Error(`ENOENT: ${this.uri}`);
      }
      return entry.bytes;
    }
    async write(data: Uint8Array | string): Promise<void> {
      if (mockWriteFailures.has(this.uri)) {
        throw new Error('ENOSPC: no space left on device');
      }
      const asBytes =
        typeof data === 'string'
          ? new Uint8Array([...data].map((c) => c.charCodeAt(0) & 0xff))
          : data;
      mockFiles.set(this.uri, { bytes: asBytes, size: asBytes.length, modificationTime: Date.now() });
    }
    open(): { readBytesSync: (n: number) => Uint8Array; close: () => void } {
      const uri = this.uri;
      return {
        readBytesSync: (n: number) => {
          const entry = mockFiles.get(uri);
          if (!entry?.bytes) {
            throw new Error(`ENOENT: ${uri}`);
          }
          if (mockCorruptReads.has(uri)) {
            return new Uint8Array(n).fill(0xab);
          }
          return entry.bytes.slice(0, n);
        },
        close: () => undefined,
      };
    }
    async move(target: FakeFile): Promise<void> {
      const entry = mockFiles.get(this.uri);
      if (!entry) {
        throw new Error(`ENOENT: ${this.uri}`);
      }
      mockFiles.set(target.uri, entry);
      mockFiles.delete(this.uri);
    }
    delete(): boolean {
      return mockFiles.delete(this.uri);
    }
  }
  class FakeDirectory {
    uri: string;
    constructor(...parts: string[]) {
      this.uri = parts.join('/');
    }
    get exists(): boolean {
      return [...mockFiles.keys()].some((uri) => uri.startsWith(`${this.uri}/`));
    }
    create(): void {
      /* the map is global */
    }
    *list(): Generator<FakeFile> {
      for (const uri of [...mockFiles.keys()]) {
        if (uri.startsWith(`${this.uri}/`) && !uri.slice(this.uri.length + 1).includes('/')) {
          yield new FakeFile(uri);
        }
      }
    }
  }
  return { Directory: FakeDirectory, File: FakeFile, Paths: { document: 'file:///docs', cache: 'file:///cache' } };
});

jest.mock('expo-file-system/legacy', () => ({
  copyAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-media-library/legacy', () => ({
  getAssetsAsync: jest.fn(async () => ({ assets: [], endCursor: null, hasNextPage: false })),
  getAssetInfoAsync: jest.fn(async () => ({})),
  SortBy: { creationTime: 'creationTime' },
}));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));
jest.mock('../services/privateStore', () => ({
  deleteFromGalleryWithSurvivors: jest.fn(() => []),
  exportPrivateToGallery: jest.fn(async () => ({})),
}));
jest.mock('../state/uiStore', () => ({
  withSystemDialogGuard: (fn: () => unknown) => fn(),
}));

const IMAGES_DIR = 'file:///docs/myreels-vault-images';
const PLAINTEXT = new TextEncoder().encode('fake-jpeg-payload-bytes');

function seedPlaintextPhoto(name = 'photo.jpg'): string {
  const uri = `${IMAGES_DIR}/${name}`;
  put(uri, { bytes: PLAINTEXT, size: PLAINTEXT.length, modificationTime: Date.now() - DAY_MS });
  return uri;
}

beforeEach(() => {
  mockFiles.clear();
  mockWriteFailures.clear();
  mockCorruptReads.clear();
});

describe('seal-path failure injection (encryptVaultFileAt)', () => {
  it('ENOSPC on the temp write: rejects, leaves NO .tmp, keeps the plaintext for a retry', async () => {
    const sourceUri = seedPlaintextPhoto();
    mockWriteFailures.add(`${IMAGES_DIR}/photo.jpg.mrlc.tmp`);

    await expect(encryptVaultFileAt(sourceUri)).rejects.toThrow('ENOSPC');

    // The catch-path sweep deleted the temp...
    expect(new File(`${IMAGES_DIR}/photo.jpg.mrlc.tmp`).exists).toBe(false);
    // ...the plaintext original is untouched, and no target was created.
    expect(new File(sourceUri).exists).toBe(true);
    expect(new File(`${IMAGES_DIR}/photo.jpg.mrlc`).exists).toBe(false);

    // A retry with storage freed must now SUCCEED (clean slate).
    mockWriteFailures.clear();
    const sealed = await encryptVaultFileAt(sourceUri);
    expect(sealed).toBe(`${IMAGES_DIR}/photo.jpg.mrlc`);
    expect(new File(`${IMAGES_DIR}/photo.jpg.mrlc.tmp`).exists).toBe(false);
  });

  it('corrupted header (verify step): rejects AND the bad temp is deleted', async () => {
    const sourceUri = seedPlaintextPhoto();
    // The write lands, but the header read returns garbage → hasVaultMagic false.
    mockCorruptReads.add(`${IMAGES_DIR}/photo.jpg.mrlc.tmp`);

    await expect(encryptVaultFileAt(sourceUri)).rejects.toThrow('ciphertext verify failed');

    expect(new File(`${IMAGES_DIR}/photo.jpg.mrlc.tmp`).exists).toBe(false);
    expect(new File(sourceUri).exists).toBe(true);
  });

  it('NEVER overwrites an interrupted earlier run’s final ciphertext', async () => {
    const sourceUri = seedPlaintextPhoto();
    // An earlier crashed run already moved a (verified) ciphertext in place.
    put(`${IMAGES_DIR}/photo.jpg.mrlc`, {
      bytes: new Uint8Array(32),
      size: 32,
      modificationTime: Date.now() - DAY_MS,
    });

    await expect(encryptVaultFileAt(sourceUri)).rejects.toThrow('target already exists');
    // The pre-existing ciphertext was not replaced...
    expect(new File(`${IMAGES_DIR}/photo.jpg.mrlc`).size).toBe(32);
    // ...and no temp was even created.
    expect(new File(`${IMAGES_DIR}/photo.jpg.mrlc.tmp`).exists).toBe(false);
  });

  it('a successful seal: magic-prefixed target, source removed, no temp left', async () => {
    const sourceUri = seedPlaintextPhoto();

    const sealedUri = await encryptVaultFileAt(sourceUri);

    expect(sealedUri).toBe(`${IMAGES_DIR}/photo.jpg.mrlc`);
    const sealed = await new File(sealedUri as string).bytes();
    expect(hasVaultMagic(sealed.slice(0, VAULT_MAGIC.length))).toBe(true);
    expect(new File(`${IMAGES_DIR}/photo.jpg.mrlc.tmp`).exists).toBe(false);
    expect(new File(sourceUri).exists).toBe(false);
  });

  it('files over the encryption cap are skipped (null), never half-sealed; images are uncapped', async () => {
    // FILES over the cap: skipped entirely, nothing written, nothing temp'd.
    const bigFile = 'file:///docs/myreels-vault-files/huge.zip';
    put(bigFile, { bytes: PLAINTEXT, size: MAX_ENCRYPT_BYTES + 1, modificationTime: Date.now() });

    await expect(encryptVaultFileAt(bigFile)).resolves.toBeNull();
    expect(new File('file:///docs/myreels-vault-files/huge.zip.mrlc').exists).toBe(false);
    expect(new File('file:///docs/myreels-vault-files/huge.zip.mrlc.tmp').exists).toBe(false);

    // IMAGES are encrypted UNCONDITIONALLY (camera photos are bounded) —
    // the documented policy in shouldEncryptAtRest.
    const bigImage = `${IMAGES_DIR}/huge.jpg`;
    put(bigImage, { bytes: PLAINTEXT, size: MAX_ENCRYPT_BYTES + 1, modificationTime: Date.now() });

    const sealed = await encryptVaultFileAt(bigImage);
    expect(sealed).toBe(`${IMAGES_DIR}/huge.jpg.mrlc`);
    expect(new File(`${IMAGES_DIR}/huge.jpg.mrlc.tmp`).exists).toBe(false);
  });
});

describe('process-death leftovers vs the vault listing (A-26 guard)', () => {
  it('a leftover .tmp and a thumb sibling never surface as vault entries', () => {
    put(`${IMAGES_DIR}/photo.jpg.mrlc`, {
      bytes: new Uint8Array(16),
      size: 16,
      modificationTime: 2000,
    });
    put(`${IMAGES_DIR}/photo.jpg.thumb.mrlc`, {
      bytes: new Uint8Array(4),
      size: 4,
      modificationTime: 2000,
    });
    // A process death mid-seal left this behind (the catch never ran).
    put(`${IMAGES_DIR}/interrupted.jpg.mrlc.tmp`, {
      bytes: new Uint8Array(24),
      size: 24,
      modificationTime: 2000,
    });

    const entries = listVaultEntries('images');

    expect(entries.map((e) => e.filename)).toEqual(['photo.jpg']);
    expect(entries[0].encrypted).toBe(true);
  });

  it('sweepVaultTempFiles CURRENT scope: cache temps swept, vault-dir .tmp leftovers are NOT (A-26)', () => {
    const cacheTmp = 'file:///cache/myreels-vault-tmp/myreels-tmp-123.jpg';
    const vaultTmp = `${IMAGES_DIR}/interrupted.jpg.mrlc.tmp`;
    put(cacheTmp, { size: 10, modificationTime: Date.now() - DAY_MS });
    put(vaultTmp, { size: 24, modificationTime: Date.now() - DAY_MS });

    sweepVaultTempFiles(0);

    // The boot-time cache sweep removes decrypted-share leftovers...
    expect(new File(cacheTmp).exists).toBe(false);
    // ...but the seal-path temp inside the vault directory survives today.
    // When A-26 is fixed (sweeping vault-dir .tmp mockFiles too), flip this to
    // .toBe(false) — this assertion is the documented gap, not a desired
    // behavior.
    expect(new File(vaultTmp).exists).toBe(true);
    void new Directory(Paths.document, 'myreels-vault-images');
  });
});
