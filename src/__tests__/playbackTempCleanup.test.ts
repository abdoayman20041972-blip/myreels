/**
 * in-use markers must not outlive the temp file they protect: a force wipe
 * (lock/background) deletes the file AND drops the marker, so a new file
 * that later reuses the name is not falsely protected.
 */
const mockFs = new Map<string, Uint8Array>();

jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(...parts: Array<string | { uri: string }>) {
      this.uri = parts
        .map((p) => (typeof p === 'string' ? p : p.uri))
        .join('/')
        .replace(/\/+/g, '/')
        .replace('file:/', 'file:///');
    }
    get exists() {
      return mockFs.has(this.uri);
    }
    create() {
      mockFs.set(this.uri, new Uint8Array(0));
    }
    delete() {
      mockFs.delete(this.uri);
    }
  }
  class Directory {
    uri: string;
    exists = true;
    constructor(...parts: Array<string | { uri: string }>) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/') + '/';
    }
    create() {}
    list(): File[] {
      const out: File[] = [];
      for (const key of mockFs.keys()) {
        if (key.startsWith(this.uri)) {
          out.push(new File(key));
        }
      }
      return out;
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
  AESSealedData: { fromParts: (_n: Uint8Array, sealed: Uint8Array) => ({ sealed }) },
  aesEncryptAsync: async () => ({ ciphertext: async () => new Uint8Array(0) }),
  aesDecryptAsync: async () => new Uint8Array(0),
}));
jest.mock('../services/vaultCrypto', () => ({
  getVaultMasterKey: async () => new Uint8Array(32),
}));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

import {
  cleanPlaybackTemp,
  deletePlaybackFile,
  markPlaybackInUse,
} from '../services/videoCrypto';

const PLAY = 'file:///cache/myreels-play/';

describe('cleanPlaybackTemp in-use markers', () => {
  beforeEach(() => mockFs.clear());

  it('a force wipe deletes the file AND drops its in-use marker', () => {
    mockFs.set(`${PLAY}a-1.mp4`, new Uint8Array(8));
    mockFs.set(`${PLAY}b-2.mp4`, new Uint8Array(8));
    markPlaybackInUse(`${PLAY}a-1.mp4`);

    // non-force: the in-use file survives, the unmarked one goes
    expect(cleanPlaybackTemp(null, false)).toBe(1);
    expect(mockFs.has(`${PLAY}a-1.mp4`)).toBe(true);
    expect(mockFs.has(`${PLAY}b-2.mp4`)).toBe(false);

    // force: the in-use file goes too...
    expect(cleanPlaybackTemp(null, true)).toBe(1);
    expect(mockFs.has(`${PLAY}a-1.mp4`)).toBe(false);

    // ...and its marker is gone: a new file reusing the name is NOT protected
    mockFs.set(`${PLAY}a-1.mp4`, new Uint8Array(8));
    expect(cleanPlaybackTemp(null, false)).toBe(1);
    expect(mockFs.has(`${PLAY}a-1.mp4`)).toBe(false);
  });

  it('keepUri survives even a force wipe and keeps its marker', () => {
    mockFs.set(`${PLAY}c-3.mp4`, new Uint8Array(8));
    markPlaybackInUse(`${PLAY}c-3.mp4`);
    expect(cleanPlaybackTemp(`${PLAY}c-3.mp4`, true)).toBe(0);
    expect(mockFs.has(`${PLAY}c-3.mp4`)).toBe(true);
    // still protected afterwards (marker kept with the file)
    expect(cleanPlaybackTemp(null, false)).toBe(0);
  });

  it('deletePlaybackFile drops the marker with the file', () => {
    mockFs.set(`${PLAY}d-4.mp4`, new Uint8Array(8));
    markPlaybackInUse(`${PLAY}d-4.mp4`);
    deletePlaybackFile(`${PLAY}d-4.mp4`);
    expect(mockFs.has(`${PLAY}d-4.mp4`)).toBe(false);
    // a new file with the same name is not protected by the dead marker
    mockFs.set(`${PLAY}d-4.mp4`, new Uint8Array(8));
    expect(cleanPlaybackTemp(null, false)).toBe(1);
  });
});
