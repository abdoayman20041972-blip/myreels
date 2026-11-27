const mockFiles = new Map<string, Uint8Array>();
const mockDirs = new Set<string>();
const mockDeleted: string[] = [];

jest.mock('expo-file-system', () => {
  class Directory {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri)).join('/');
    }
    get exists() {
      return mockDirs.has(this.uri);
    }
    create() {
      mockDirs.add(this.uri);
    }
    list() {
      return [...mockFiles.keys()]
        .filter((k) => k.startsWith(`${this.uri}/`))
        .map((k) => new File(k));
    }
  }
  class File {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri)).join('/');
    }
    get name() {
      return this.uri.slice(this.uri.lastIndexOf('/') + 1);
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    create() {
      mockFiles.set(this.uri, new Uint8Array());
    }
    async write(b: Uint8Array) {
      mockFiles.set(this.uri, b);
    }
    async bytes() {
      return mockFiles.get(this.uri) ?? new Uint8Array();
    }
    delete() {
      mockDeleted.push(this.uri);
      mockFiles.delete(this.uri);
    }
    async move(t: File) {
      mockFiles.set(t.uri, mockFiles.get(this.uri) ?? new Uint8Array());
      mockFiles.delete(this.uri);
    }
  }
  return { Directory, File, Paths: { document: 'doc', cache: 'cache' } };
});
jest.mock('expo-video-thumbnails', () => ({
  getThumbnailAsync: jest.fn(async () => {
    mockFiles.set('tmp/frame.jpg', new Uint8Array([1, 2, 3, 4]));
    return { uri: 'tmp/frame.jpg' };
  }),
}));
jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: jest.fn(async () => {
    mockFiles.set('tmp/small.jpg', new Uint8Array([9, 8, 7]));
    return { uri: 'tmp/small.jpg' };
  }),
  SaveFormat: { JPEG: 'jpeg' },
}));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));
let mockWipeCb: (() => void) | undefined;
jest.mock('../services/vaultCrypto', () => ({
  // reversible fake: "sealed" = bytes reversed + marker byte
  encryptBytes: async (p: Uint8Array) => new Uint8Array([255, ...Array.from(p).reverse()]),
  decryptBytes: async (p: Uint8Array) => new Uint8Array(Array.from(p).slice(1).reverse()),
  onDecryptedCacheClear: (cb: () => void) => {
    mockWipeCb = cb;
  },
}));
const mockDecrypt = jest.fn(async (_enc: string, id: string) => ({ ok: true as const, uri: `cache/${id}.mp4` }));
const mockDeletePlay = jest.fn();
jest.mock('../services/videoCrypto', () => ({
  onForceWipe: () => () => undefined,
  decryptVideoForPlayback: (enc: string, id: string) => mockDecrypt(enc, id),
  deletePlaybackFile: (u: string) => mockDeletePlay(u),
}));

import {
  dropEncryptedThumb,
  hasEncryptedThumb,
  loadEncryptedThumb,
  makeEncryptedThumb,
  requestEncryptedThumbBackfill,
  resetBackfillForTests,
  sweepEncryptedThumbs,
} from '../services/encryptedThumbs';

describe('encryptedThumbs', () => {
  beforeEach(() => {
    mockFiles.clear();
    mockDirs.clear();
    mockDeleted.length = 0;
  });

  it('stores the frame ENCRYPTED, deletes every plaintext temp, serves it from memory only', async () => {
    expect(await makeEncryptedThumb('v1', 'file:///a.mp4')).toBe(true);
    expect(hasEncryptedThumb('v1')).toBe(true);
    const stored = mockFiles.get('doc/myreels-vthumbs/v1.thumb.mrlc');
    expect(stored?.[0]).toBe(255); // ciphertext, not the JPEG bytes
    expect(Array.from(stored ?? [])).not.toEqual([9, 8, 7]);
    expect(mockFiles.has('tmp/frame.jpg')).toBe(false);
    expect(mockFiles.has('tmp/small.jpg')).toBe(false);
    const uri = await loadEncryptedThumb('v1');
    expect(uri?.startsWith('data:image/jpeg;base64,')).toBe(true);
    // no plaintext file was ever written next to the ciphertext
    expect([...mockFiles.keys()].filter((k) => k.startsWith('doc/')).length).toBe(1);
  });

  it('a lock/background wipe empties the memory copy; the next load decrypts again', async () => {
    await makeEncryptedThumb('v1', 'file:///a.mp4');
    const a = await loadEncryptedThumb('v1');
    mockWipeCb?.();
    const b = await loadEncryptedThumb('v1');
    expect(b).toBe(a); // same content, re-decrypted from the encrypted file
  });

  it('no thumb yet -> null (the lock placeholder stays)', async () => {
    expect(await loadEncryptedThumb('nope')).toBeNull();
  });

  it('drop and sweep remove thumbs of videos that are gone or no longer encrypted', async () => {
    await makeEncryptedThumb('v1', 'x');
    await makeEncryptedThumb('v2', 'x');
    dropEncryptedThumb('v1');
    expect(hasEncryptedThumb('v1')).toBe(false);
    expect(sweepEncryptedThumbs(new Set(['v3']))).toBe(1);
    expect(hasEncryptedThumb('v2')).toBe(false);
  });

  it('a wipe landing MID-DECRYPT keeps the frame out of the wiped cache (wipe race)', async () => {
    await makeEncryptedThumb('v1', 'file:///a.mp4');
    mockWipeCb?.(); // empty the memory copy so the next load hits the disk
    // Start a load whose decrypt resolves only after the test triggers a
    // second wipe: without the epoch check the frame would be re-cached
    // INTO the wiped cache.
    const pending = loadEncryptedThumb('v1');
    mockWipeCb?.();
    expect(await pending).toBeNull();
    // The file is still there, so a fresh load after the wipe decrypts fine.
    const after = await loadEncryptedThumb('v1');
    expect(after?.startsWith('data:image/jpeg;base64,')).toBe(true);
  });

  it('backfill: an old encrypted video with no thumb gets one (decrypt temp, frame, encrypt, delete temp)', async () => {
    resetBackfillForTests();
    mockDecrypt.mockClear();
    mockDeletePlay.mockClear();
    requestEncryptedThumbBackfill('old1', 'file:///enc/old1.mrl');
    requestEncryptedThumbBackfill('old1', 'file:///enc/old1.mrl'); // dedup
    for (let i = 0; i < 20 && !hasEncryptedThumb('old1'); i += 1) {
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(hasEncryptedThumb('old1')).toBe(true);
    expect(mockDecrypt).toHaveBeenCalledTimes(1);
    expect(mockDeletePlay).toHaveBeenCalledWith('cache/old1.mp4');
    // already has one: no new decrypt
    requestEncryptedThumbBackfill('old1', 'file:///enc/old1.mrl');
    expect(mockDecrypt).toHaveBeenCalledTimes(1);
  });
});
