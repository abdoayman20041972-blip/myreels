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
const mockHead = jest.fn(async (_enc: string, id: string) => ({
  ok: true as const,
  uri: `cache/${id}-head.mp4`,
  complete: false,
}));
let mockSize = 10 * 1024 * 1024;
jest.mock('../services/videoCrypto', () => ({
  onForceWipe: () => () => undefined,
  decryptVideoForPlayback: (enc: string, id: string) => mockDecrypt(enc, id),
  decryptVideoHeadForPlayback: (enc: string, id: string) => mockHead(enc, id),
  fileBytes: () => mockSize,
  deletePlaybackFile: (u: string) => mockDeletePlay(u),
}));

import * as VideoThumbnails from 'expo-video-thumbnails';
import { appendErrorLog } from '../ui/errorLog';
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

  const waitIdle = async (cond: () => boolean): Promise<void> => {
    for (let i = 0; i < 40 && !cond(); i += 1) {
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  const thumbs = VideoThumbnails.getThumbnailAsync as jest.Mock;

  beforeEach(() => {
    resetBackfillForTests();
    mockDecrypt.mockClear();
    mockHead.mockClear();
    mockDeletePlay.mockClear();
    (appendErrorLog as jest.Mock).mockClear();
    mockSize = 10 * 1024 * 1024;
  });

  it('backfill: a head-only temp gives the frame, no full decrypt, temp deleted', async () => {
    requestEncryptedThumbBackfill('old1', 'file:///enc/old1.mrl');
    requestEncryptedThumbBackfill('old1', 'file:///enc/old1.mrl'); // dedup
    await waitIdle(() => hasEncryptedThumb('old1'));
    expect(hasEncryptedThumb('old1')).toBe(true);
    expect(mockHead).toHaveBeenCalledTimes(1);
    expect(mockDecrypt).not.toHaveBeenCalled();
    expect(mockDeletePlay).toHaveBeenCalledWith('cache/old1-head.mp4');
    // already has one: nothing runs
    requestEncryptedThumbBackfill('old1', 'file:///enc/old1.mrl');
    expect(mockHead).toHaveBeenCalledTimes(1);
  });

  it('backfill: no frame from the head -> full decrypt only for a small video', async () => {
    thumbs.mockRejectedValueOnce(new Error('no frame in the head'));
    mockSize = 100 * 1024 * 1024;
    requestEncryptedThumbBackfill('mid1', 'file:///enc/mid1.mrl');
    await waitIdle(() => hasEncryptedThumb('mid1'));
    expect(hasEncryptedThumb('mid1')).toBe(true);
    expect(mockDecrypt).toHaveBeenCalledTimes(1);
    expect(mockDeletePlay).toHaveBeenCalledWith('cache/mid1-head.mp4');
    expect(mockDeletePlay).toHaveBeenCalledWith('cache/mid1.mp4');
  });

  it('backfill: no frame from the head and a LARGE video -> placeholder kept, logged, no full decrypt', async () => {
    thumbs.mockRejectedValueOnce(new Error('no frame in the head'));
    mockSize = 900 * 1024 * 1024;
    requestEncryptedThumbBackfill('big1', 'file:///enc/big1.mrl');
    await waitIdle(() => mockDeletePlay.mock.calls.length > 0);
    await new Promise((r) => setTimeout(r, 50));
    expect(hasEncryptedThumb('big1')).toBe(false);
    expect(mockDecrypt).not.toHaveBeenCalled();
    expect(mockDeletePlay).toHaveBeenCalledWith('cache/big1-head.mp4');
    const logs = (appendErrorLog as jest.Mock).mock.calls.map((c) => c[0].message as string);
    expect(logs.some((m) => m.includes('big1') && m.includes('too large'))).toBe(true);
    // failed once = not retried in a loop
    requestEncryptedThumbBackfill('big1', 'file:///enc/big1.mrl');
    expect(mockHead).toHaveBeenCalledTimes(1);
  });

  it('backfill: a head decrypt failure is logged with its reason and remembered', async () => {
    mockHead.mockResolvedValueOnce({ ok: false, reason: 'no-space' } as never);
    requestEncryptedThumbBackfill('ns1', 'file:///enc/ns1.mrl');
    await waitIdle(() => (appendErrorLog as jest.Mock).mock.calls.length > 0);
    const logs = (appendErrorLog as jest.Mock).mock.calls.map((c) => c[0].message as string);
    expect(logs.some((m) => m.includes('ns1') && m.includes('no-space'))).toBe(true);
    expect(hasEncryptedThumb('ns1')).toBe(false);
    expect(mockDecrypt).not.toHaveBeenCalled();
  });

  it('backfill: a head that is already the whole video does not retry a full decrypt', async () => {
    mockHead.mockResolvedValueOnce({ ok: true, uri: 'cache/w1-head.mp4', complete: true });
    thumbs.mockRejectedValueOnce(new Error('unreadable'));
    requestEncryptedThumbBackfill('w1', 'file:///enc/w1.mrl');
    await waitIdle(() => mockDeletePlay.mock.calls.length > 0);
    await new Promise((r) => setTimeout(r, 50));
    expect(mockDecrypt).not.toHaveBeenCalled();
    expect(mockDeletePlay).toHaveBeenCalledWith('cache/w1-head.mp4');
  });
});
