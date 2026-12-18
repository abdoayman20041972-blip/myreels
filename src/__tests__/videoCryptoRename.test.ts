/**
 * Root-cause regression: expo-file-system's File.move() repoints the instance
 * at the destination, and the old `finally { removeQuietly(part) }` then
 * deleted the finished file. This test runs the real encrypt/decrypt service
 * against an in-memory file system with those exact move semantics.
 */
const mockFs = new Map<string, Uint8Array>();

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
    Paths: { cache: { uri: 'file:///cache' }, availableDiskSpace: 10 * 1024 * 1024 * 1024 },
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
  getVaultMasterKey: async () => new Uint8Array(32),
}));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

import {
  decryptVideoFile,
  decryptVideoForPlayback,
  encryptVideoFile,
} from '../services/videoCrypto';

function seedPlain(uri: string, size: number): Uint8Array {
  const data = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) data[i] = (i * 31) % 251;
  mockFs.set(uri, data);
  return data;
}

describe('video encrypt/decrypt keep their result after the rename', () => {
  beforeEach(() => mockFs.clear());

  it('the encrypted file exists after encryptVideoFile and no .part is left', async () => {
    seedPlain('file:///p/a.mp4', 2.5 * 1024 * 1024);
    const res = await encryptVideoFile('file:///p/a.mp4', 'file:///p/a.mrlv');
    expect(res.ok).toBe(true);
    expect(mockFs.has('file:///p/a.mrlv')).toBe(true);
    expect(mockFs.has('file:///p/a.mrlv.part')).toBe(false);
  });

  it('round trip: decrypted playback copy exists and equals the original', async () => {
    const plain = seedPlain('file:///p/a.mp4', 2.5 * 1024 * 1024);
    expect((await encryptVideoFile('file:///p/a.mp4', 'file:///p/a.mrlv')).ok).toBe(true);
    const out = await decryptVideoForPlayback('file:///p/a.mrlv', 'vid1');
    expect(out.ok).toBe(true);
    if (out.ok) {
      const got = mockFs.get(out.uri);
      expect(got).toBeDefined();
      expect(Buffer.from(got!).equals(Buffer.from(plain))).toBe(true);
    }
  });

  it('decryptVideoFile leaves the plain file in place', async () => {
    seedPlain('file:///p/a.mp4', 1024 * 1024 + 5);
    await encryptVideoFile('file:///p/a.mp4', 'file:///p/a.mrlv');
    const res = await decryptVideoFile('file:///p/a.mrlv', 'file:///p/b.mp4');
    expect(res.ok).toBe(true);
    expect(mockFs.has('file:///p/b.mp4')).toBe(true);
  });
});

describe('unknown free space (v7.2.1)', () => {
  beforeEach(() => mockFs.clear());

  it('a decrypt is NOT refused when the free-space reading is unknown (NaN)', async () => {
    seedPlain('file:///p/a.mp4', 1024 * 1024 + 5);
    expect((await encryptVideoFile('file:///p/a.mp4', 'file:///p/a.mrlv')).ok).toBe(true);
    const fs = jest.requireMock('expo-file-system') as { Paths: { availableDiskSpace: number } };
    const before = fs.Paths.availableDiskSpace;
    fs.Paths.availableDiskSpace = Number.NaN;
    try {
      const res = await decryptVideoFile('file:///p/a.mrlv', 'file:///p/c.mp4');
      expect(res.ok).toBe(true);
    } finally {
      fs.Paths.availableDiskSpace = before;
    }
  });

  it('a KNOWN shortage still refuses', async () => {
    seedPlain('file:///p/a.mp4', 1024 * 1024 + 5);
    expect((await encryptVideoFile('file:///p/a.mp4', 'file:///p/a.mrlv')).ok).toBe(true);
    const fs = jest.requireMock('expo-file-system') as { Paths: { availableDiskSpace: number } };
    const before = fs.Paths.availableDiskSpace;
    fs.Paths.availableDiskSpace = 1024;
    try {
      const res = await decryptVideoFile('file:///p/a.mrlv', 'file:///p/d.mp4');
      expect(res.ok).toBe(false);
    } finally {
      fs.Paths.availableDiskSpace = before;
    }
  });
});
