/**
 * 8.0.0 (L4) — a failed materializePlain must not touch other temp files
 * (a running prefetch's `.part`, a thumbnail head temp), and the boot sweep
 * clears every temp in the playback dir (and only that dir).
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
    rename(newName: string) {
      const target = `${this.uri.slice(0, this.uri.lastIndexOf('/'))}/${newName}`;
      const data = mockFs.get(this.uri);
      if (!data) throw new Error('missing source');
      mockFs.delete(this.uri);
      mockFs.set(target, data);
      this.uri = target;
    }
    delete() {
      mockFs.delete(this.uri);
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
      return [...mockFs.keys()].filter((k) => k.startsWith(this.uri)).map((k) => new File(k));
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
  cleanPlaybackTemp,
  encryptVideoFile,
  materializePlain,
  setSpaceReclaimer,
} from '../services/videoCrypto';

const MIB = 1024 * 1024;
const PLAY = 'file:///cache/myreels-play/';

async function seedEncrypted(): Promise<void> {
  const data = new Uint8Array(2 * MIB).map((_, i) => (i * 31) % 251);
  mockFs.set('file:///p/a.mp4', data);
  expect((await encryptVideoFile('file:///p/a.mp4', 'file:///p/a.mrlv')).ok).toBe(true);
}

describe('temp cleanup (8.0.0)', () => {
  beforeEach(() => {
    mockFs.clear();
    mockFree = 10 * 1024 * MIB;
    mockKeyError = false;
  });

  it('a failed materializePlain leaves other running temps untouched', async () => {
    await seedEncrypted();
    mockFs.set(`${PLAY}other-3.mp4.part`, new Uint8Array([1])); // a prefetch mid-write
    mockFs.set(`${PLAY}thumb-head-4.mp4.part`, new Uint8Array([2])); // a head decrypt
    mockFree = 10 * MIB; // forces no-space
    const res = await materializePlain({ id: 'v1', uri: 'file:///p/a.mrlv', is_encrypted: 1 });
    expect(!res.ok && res.reason).toBe('no-space');
    expect(mockFs.has(`${PLAY}other-3.mp4.part`)).toBe(true);
    expect(mockFs.has(`${PLAY}thumb-head-4.mp4.part`)).toBe(true);
    expect([...mockFs.keys()].some((k) => k.startsWith(`${PLAY}x-v1`))).toBe(false);
  });

  it('a successful materializePlain is released by its own release()', async () => {
    await seedEncrypted();
    const res = await materializePlain({ id: 'v1', uri: 'file:///p/a.mrlv', is_encrypted: 1 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(mockFs.has(res.uri)).toBe(true);
    // the mock Directory has no uri normalisation: release only deletes inside the play dir
    res.release();
    expect(mockFs.has(res.uri)).toBe(false);
  });

  it('the boot sweep removes every temp in the playback dir (head temps, .part) and nothing else', async () => {
    await seedEncrypted();
    mockFs.set(`${PLAY}a-1.mp4`, new Uint8Array([1]));
    mockFs.set(`${PLAY}a-head-2.mp4`, new Uint8Array([1]));
    mockFs.set(`${PLAY}a-head-3.mp4.part`, new Uint8Array([1]));
    const removed = cleanPlaybackTemp();
    expect(removed).toBe(3);
    // the encrypted video and the plain original are outside the sweep
    expect(mockFs.has('file:///p/a.mrlv')).toBe(true);
    expect(mockFs.has('file:///p/a.mp4')).toBe(true);
  });

  describe('materializePlain no-space: reclaim once, retry once', () => {
    afterEach(() => setSpaceReclaimer(null));

    it('succeeds on the retry when the reclaimer gives the room back', async () => {
      await seedEncrypted();
      mockFree = 10 * MIB;
      const reclaim = jest.fn(async () => {
        mockFree = 10 * 1024 * MIB; // the window released its copies
      });
      setSpaceReclaimer(reclaim);
      const res = await materializePlain({ id: 'v1', uri: 'file:///p/a.mrlv', is_encrypted: 1 });
      expect(res.ok).toBe(true);
      expect(reclaim).toHaveBeenCalledTimes(1);
      if (res.ok) res.release();
    });

    it('only ONE retry: still no room after reclaiming reports no-space', async () => {
      await seedEncrypted();
      mockFree = 10 * MIB;
      const reclaim = jest.fn(async () => undefined);
      setSpaceReclaimer(reclaim);
      const res = await materializePlain({ id: 'v1', uri: 'file:///p/a.mrlv', is_encrypted: 1 });
      expect(!res.ok && res.reason).toBe('no-space');
      expect(reclaim).toHaveBeenCalledTimes(1);
    });

    it('a failing reclaimer does not break the outcome; other failures are not retried', async () => {
      await seedEncrypted();
      mockFree = 10 * MIB;
      setSpaceReclaimer(async () => {
        throw new Error('boom');
      });
      const res = await materializePlain({ id: 'v1', uri: 'file:///p/a.mrlv', is_encrypted: 1 });
      expect(!res.ok && res.reason).toBe('no-space');
      const reclaim = jest.fn(async () => undefined);
      setSpaceReclaimer(reclaim);
      mockFree = 10 * 1024 * MIB;
      mockFs.delete('file:///p/a.mrlv'); // an unreadable source is a plain error
      const res2 = await materializePlain({ id: 'v1', uri: 'file:///p/a.mrlv', is_encrypted: 1 });
      expect(res2.ok).toBe(false);
      expect(reclaim).not.toHaveBeenCalled();
    });
  });
});
