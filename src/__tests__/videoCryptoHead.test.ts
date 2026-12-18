/**
 * 8.0.0 (L3) — head-only playback temp: prefix of the plaintext, `complete`
 * flag, and no leftover file on any failure.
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


import {
  decryptVideoHeadForPlayback,
  encryptVideoFile,
} from '../services/videoCrypto';

const MIB = 1024 * 1024;
let plain = new Uint8Array(0);

async function seedEncrypted(size: number): Promise<void> {
  plain = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) plain[i] = (i * 31) % 251;
  mockFs.set('file:///p/a.mp4', plain);
  expect((await encryptVideoFile('file:///p/a.mp4', 'file:///p/a.mrlv')).ok).toBe(true);
}
const names = (): string[] => [...mockFs.keys()].sort();

describe('decryptVideoHeadForPlayback', () => {
  beforeEach(() => {
    mockFs.clear();
    mockFree = 10 * 1024 * MIB;
    mockKeyError = false;
  });

  it('writes the first chunks only, as a prefix of the plain video, not complete', async () => {
    await seedEncrypted(5 * MIB + 10);
    const res = await decryptVideoHeadForPlayback('file:///p/a.mrlv', 'vid1', 2 * MIB);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.complete).toBe(false);
    const out = mockFs.get(res.uri)!;
    expect(out.length).toBe(2 * MIB);
    expect(out).toEqual(plain.slice(0, 2 * MIB));
    expect(names().some((n) => n.endsWith('.part'))).toBe(false);
    // the encrypted original is untouched
    expect(mockFs.has('file:///p/a.mrlv')).toBe(true);
  });

  it('a small video comes back complete and equal to the original', async () => {
    await seedEncrypted(MIB + 7);
    const res = await decryptVideoHeadForPlayback('file:///p/a.mrlv', 'vid1', 8 * MIB);
    expect(res.ok && res.complete).toBe(true);
    if (res.ok) expect(mockFs.get(res.uri)).toEqual(plain);
  });

  it('cancel mid-way leaves no file at all', async () => {
    await seedEncrypted(5 * MIB);
    const before = names();
    let n = 0;
    const res = await decryptVideoHeadForPlayback('file:///p/a.mrlv', 'vid1', 5 * MIB, {
      shouldCancel: () => (n += 1) > 2,
    });
    expect(res).toEqual({ ok: false, reason: 'cancelled' });
    expect(names()).toEqual(before);
  });

  it('an unreadable header leaves no file at all', async () => {
    await seedEncrypted(3 * MIB);
    const enc = mockFs.get('file:///p/a.mrlv')!.slice();
    enc[0] ^= 1; // bad header (the toy cipher here has no real tag check)
    mockFs.set('file:///p/a.mrlv', enc);
    const before = names();
    const res = await decryptVideoHeadForPlayback('file:///p/a.mrlv', 'vid1', 3 * MIB);
    expect(res.ok).toBe(false);
    expect(names()).toEqual(before);
  });

  it('no-space is checked against the HEAD size, not the whole file', async () => {
    await seedEncrypted(5 * MIB);
    mockFree = 80 * MIB; // head 2 MiB + 64 MiB margin fits
    expect((await decryptVideoHeadForPlayback('file:///p/a.mrlv', 'v', 2 * MIB)).ok).toBe(true);
    mockFree = 10 * MIB; // below the 64 MiB margin
    const before = names();
    const res = await decryptVideoHeadForPlayback('file:///p/a.mrlv', 'v', 2 * MIB);
    expect(!res.ok && res.reason).toBe('no-space');
    expect(names()).toEqual(before);
  });
});
