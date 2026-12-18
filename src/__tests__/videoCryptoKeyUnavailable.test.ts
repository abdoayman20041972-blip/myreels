/**
 * R3 G2e — the REAL encrypt path (services/videoCrypto over an in-memory file
 * system, only the native cipher is a toy) when the master key is unavailable:
 * KeyUnavailableError aborts, the plaintext source is kept untouched and no
 * .part or destination file is left behind.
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
jest.mock('../services/vaultCrypto', () => {
  const actual = jest.requireActual('../services/vaultCrypto');
  return {
    KeyUnavailableError: actual.KeyUnavailableError,
    getVaultMasterKey: async () => {
      throw new actual.KeyUnavailableError();
    },
  };
});
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

import { decryptVideoFile, encryptVideoFile } from '../services/videoCrypto';

describe('real encrypt/decrypt with the master key unavailable', () => {
  beforeEach(() => mockFs.clear());

  it('encrypt: fails with the key message, source kept byte for byte, nothing left behind', async () => {
    const plain = new Uint8Array(3 * 1024 * 1024).map((_, i) => i % 251);
    mockFs.set('file:///p/a.mp4', plain.slice());
    const result = await encryptVideoFile('file:///p/a.mp4', 'file:///p/a.mrlv');
    expect(result).toEqual({ ok: false, reason: 'error', message: 'vault master key unavailable' });
    expect(mockFs.get('file:///p/a.mp4')).toEqual(plain);
    expect([...mockFs.keys()]).toEqual(['file:///p/a.mp4']); // no .part, no destination
  });

  it('decrypt: fails and leaves the encrypted file alone', async () => {
    mockFs.set('file:///p/a.mrlv', new Uint8Array(64).fill(9));
    const result = await decryptVideoFile('file:///p/a.mrlv', 'file:///p/a.mp4');
    expect(result.ok).toBe(false);
    expect([...mockFs.keys()]).toEqual(['file:///p/a.mrlv']);
  });
});
