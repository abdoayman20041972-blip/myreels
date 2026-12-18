/**
 * 8.0.0 (L2) — decrypt refusals carry readable facts: no-space reports the
 * bytes needed and free (nothing is written), a key problem is its own reason.
 * Same in-memory file system as videoCryptoRename.test.ts.
 *
 * Root-cause regression: expo-file-system's File.move() repoints the instance
 * at the destination, and the old `finally { removeQuietly(part) }` then
 * deleted the finished file. This test runs the real encrypt/decrypt service
 * against an in-memory file system with those exact move semantics.
 */
const mockFs = new Map<string, Uint8Array>();
let mockFree: number = 10 * 1024 * 1024 * 1024;
let mockKeyError = false;

jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(...parts: Array<string | { uri: string }>) {
      const base = parts.map((p) => (typeof p === 'string' ? p : p.uri));
      this.uri = base.join('/').replace(/\/+/g, '/').replace('file:/', 'file:///');
    }
    get exists() {
      return mockFs.has(this.uri);
    }
    get size() {
      return mockFs.get(this.uri)?.length ?? 0;
    }
    get name() {
      return this.uri.slice(this.uri.lastIndexOf('/') + 1);
    }
    get parentDirectory() {
      return new Directory(this.uri.slice(0, this.uri.lastIndexOf('/')));
    }
    create() {
      mockFs.set(this.uri, new Uint8Array(0));
    }
    delete() {
      mockFs.delete(this.uri);
    }
    rename(newName: string) {
      const target = `${this.uri.slice(0, this.uri.lastIndexOf('/'))}/${newName}`;
      const data = mockFs.get(this.uri);
      if (!data) throw new Error('missing source');
      mockFs.delete(this.uri);
      mockFs.set(target, data);
      this.uri = target;
    }
    // expo-file-system 58: move() is ASYNC — the rename lands a tick LATER, so
    // code that checks `dest.exists` without awaiting it sees «missing».
    async move(dest: File) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      const data = mockFs.get(this.uri);
      if (!data) throw new Error('missing source');
      mockFs.delete(this.uri);
      mockFs.set(dest.uri, data);
      this.uri = dest.uri; // the real behavior that caused the bug
    }
    open() {
      const uri = this.uri;
      let offset = 0;
      return {
        get size() {
          return mockFs.get(uri)?.length ?? 0;
        },
        get offset() {
          return offset;
        },
        set offset(v: number) {
          offset = v;
        },
        readBytes(n: number) {
          const d = mockFs.get(uri)!;
          const out = d.slice(offset, offset + n);
          offset += out.length;
          return out;
        },
        async writeBytes(b: Uint8Array) {
          const d = mockFs.get(uri) ?? new Uint8Array(0);
          const next = new Uint8Array(d.length + b.length);
          next.set(d);
          next.set(b, d.length);
          mockFs.set(uri, next);
        },
        close() {},
      };
    }
  }
  class Directory {
    uri: string;
    exists = true;
    constructor(...parts: Array<string | { uri: string }>) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/') + '/';
    }
    create() {}
    createFile(name: string) {
      const file = new File(this, name);
      if (!mockFs.has(file.uri)) {
        mockFs.set(file.uri, new Uint8Array(0));
      }
      return file;
    }
    list() {
      return [];
    }
  }
  return {
    File,
    Directory,
    FileMode: { ReadOnly: 'r', Truncate: 't' },
    Paths: {
      cache: { uri: 'file:///cache' },
      get availableDiskSpace() {
        return mockFree;
      },
    },
  };
});

jest.mock('expo-crypto', () => ({
  getRandomBytesAsync: async (n: number) => new Uint8Array(n).fill(7),
  AESEncryptionKey: { import: async () => ({}) },
  AESSealedData: {
    fromParts: (_n: Uint8Array, sealed: Uint8Array) => ({ sealed }),
  },
  // Toy cipher: ciphertext = plain XOR 0x5a, plus a 16-byte tag.
  aesEncryptAsync: async (plain: Uint8Array) => ({
    ciphertext: async () => {
      const out = new Uint8Array(plain.length + 16);
      for (let i = 0; i < plain.length; i += 1) out[i] = plain[i] ^ 0x5a;
      return out;
    },
  }),
  aesDecryptAsync: async (data: { sealed: Uint8Array }) => {
    const n = data.sealed.length - 16;
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i += 1) out[i] = data.sealed[i] ^ 0x5a;
    return out;
  },
}));
jest.mock('../services/vaultCrypto', () => ({
  getVaultMasterKey: async () => {
    if (mockKeyError) {
      const e = new Error('vault master key unavailable');
      e.name = 'KeyUnavailableError';
      throw e;
    }
    return new Uint8Array(32);
  },
}));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));


import { decryptVideoFile, decryptVideoForPlayback, encryptVideoFile } from '../services/videoCrypto';

const MIB = 1024 * 1024;

async function seedEncrypted(size: number): Promise<void> {
  const data = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) data[i] = (i * 31) % 251;
  mockFs.set('file:///p/a.mp4', data);
  expect((await encryptVideoFile('file:///p/a.mp4', 'file:///p/a.mrlv')).ok).toBe(true);
}

describe('decrypt refusals', () => {
  beforeEach(() => {
    mockFs.clear();
    mockFree = 10 * 1024 * MIB;
    mockKeyError = false;
  });

  it('no-space: reports needed and free, writes nothing, leaves the original', async () => {
    await seedEncrypted(2 * MIB);
    const encSize = mockFs.get('file:///p/a.mrlv')!.length;
    const filesBefore = mockFs.size;
    mockFree = 10 * MIB; // below size + 64 MiB margin
    const res = await decryptVideoFile('file:///p/a.mrlv', 'file:///out/a.mp4');
    expect(res).toEqual({
      ok: false,
      reason: 'no-space',
      neededBytes: encSize + 64 * MIB,
      freeBytes: 10 * MIB,
    });
    expect(mockFs.size).toBe(filesBefore); // no .part, no output
    expect(mockFs.has('file:///p/a.mrlv')).toBe(true);
  });

  it('an unknown free-space reading still lets the decrypt run (temp copy only)', async () => {
    await seedEncrypted(2 * MIB);
    mockFree = Number.NaN;
    const res = await decryptVideoFile('file:///p/a.mrlv', 'file:///out/a.mp4');
    expect(res.ok).toBe(true);
  });

  it('a key problem is reported as key-unavailable and leaves no temp file', async () => {
    await seedEncrypted(2 * MIB);
    mockKeyError = true;
    // the key promise is cached per module instance: load a fresh one
    let fresh: typeof import('../services/videoCrypto') = undefined as never;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      fresh = require('../services/videoCrypto');
    });
    const files = new Set(mockFs.keys());
    const res = await fresh.decryptVideoForPlayback('file:///p/a.mrlv', 'vid1');
    expect(res.ok).toBe(false);
    expect(!res.ok && res.reason).toBe('key-unavailable');
    expect(new Set(mockFs.keys())).toEqual(files);
  });
});
