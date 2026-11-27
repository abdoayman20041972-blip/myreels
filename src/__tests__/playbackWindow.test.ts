type Deferred = {
  id: string;
  seq: number;
  opts: { shouldCancel?: () => boolean };
  resolve: (r: unknown) => void;
  reject: (e: unknown) => void;
};
const mockCalls: Deferred[] = [];
const mockDeleted: string[] = [];
let mockWipe: (() => void) | undefined;
let mockSeq = 0;
// per-encUri sizes and the free space the budget sees (default: small + roomy)
const mockSizes = new Map<string, number>();
let mockFree = 50 * 1024 * 1024 * 1024;

jest.mock('../services/privateStore', () => ({ privateFileExists: () => true }));
jest.mock('../services/encryptedThumbs', () => ({
  hasEncryptedThumb: () => true,
  makeEncryptedThumb: jest.fn(async () => true),
}));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));
jest.mock('../services/videoCrypto', () => ({
  decryptVideoForPlayback: (_enc: string, id: string, opts: Deferred['opts']) =>
    new Promise((resolve, reject) => {
      mockSeq += 1;
      mockCalls.push({ id, seq: mockSeq, opts, resolve, reject });
    }),
  deletePlaybackFile: (u: string) => void mockDeleted.push(u),
  markPlaybackInUse: () => undefined,
  fileBytes: (u: string) => mockSizes.get(u) ?? 10 * 1024 * 1024,
  freeDiskBytes: () => mockFree,
  onForceWipe: (cb: () => void) => {
    mockWipe = cb;
    return () => undefined;
  },
}));

import {
  demand,
  getWindowSnapshot,
  newWindowOwner,
  resetPlaybackWindowForTests,
  setWindow,
} from '../services/playbackWindow';
import { useLockStore } from '../state/lockStore';

const it3 = (id: string) => ({ id, encUri: `enc://${id}` });
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};
const finish = async (c: Deferred) => {
  c.resolve({ ok: true, uri: `plain://${c.id}-${c.seq}` });
  await flush();
};

describe('playbackWindow', () => {
  beforeEach(() => {
    resetPlaybackWindowForTests();
    mockCalls.length = 0;
    mockDeleted.length = 0;
    mockSizes.clear();
    mockFree = 50 * 1024 * 1024 * 1024;
    useLockStore.setState({ locked: false });
  });

  it('the current video decrypts first; neighbours go one at a time after it', async () => {
    const owner = newWindowOwner();
    const release = demand('b', 'enc://b');
    setWindow(owner, [it3('b'), it3('c'), it3('a')]);
    expect(mockCalls.map((c) => c.id)).toEqual(['b']);
    expect(getWindowSnapshot('b').phase).toBe('decrypting');
    await finish(mockCalls[0]);
    expect(getWindowSnapshot('b').phase).toBe('ready');
    expect(mockCalls.map((c) => c.id)).toEqual(['b', 'c']); // one prefetch only
    await finish(mockCalls[1]);
    expect(mockCalls.map((c) => c.id)).toEqual(['b', 'c', 'a']);
    release();
  });

  it('a running prefetch is cancelled when the current video needs its decrypt, then resumes', async () => {
    const owner = newWindowOwner();
    setWindow(owner, [it3('b'), it3('c')]); // nothing demanded yet: prefetch runs
    expect(mockCalls.map((c) => c.id)).toEqual(['b']);
    const prefetchB = mockCalls[0];
    demand('c', 'enc://c'); // user swiped to c
    expect(prefetchB.opts.shouldCancel?.()).toBe(true);
    expect(mockCalls.map((c) => c.id)).toEqual(['b', 'c']);
    prefetchB.resolve({ ok: false, reason: 'cancelled' });
    await flush();
    await finish(mockCalls[1]);
    expect(getWindowSnapshot('c').phase).toBe('ready');
    expect(mockCalls.map((c) => c.id)).toEqual(['b', 'c', 'b']); // b retried after c
  });

  it('a copy that leaves the window is cancelled (running) or deleted (ready)', async () => {
    const owner = newWindowOwner();
    setWindow(owner, [it3('a'), it3('b')]);
    await finish(mockCalls[0]); // a ready
    const uriA = getWindowSnapshot('a').uri;
    expect(uriA).toBeTruthy();
    const runningB = mockCalls[1];
    setWindow(owner, [it3('c')]); // window moved: a and b leave
    expect(mockDeleted).toContain(uriA);
    expect(runningB.opts.shouldCancel?.()).toBe(true);
    expect(getWindowSnapshot('a').phase).toBe('idle');
    // a late result of the cancelled run is deleted, never kept
    await finish(runningB);
    expect(mockDeleted).toContain(`plain://b-${runningB.seq}`);
    expect(getWindowSnapshot('b').uri).toBeNull();
  });

  it('locking drops every copy and stops all decrypts; unlocking refills', async () => {
    const owner = newWindowOwner();
    setWindow(owner, [it3('a'), it3('b')]);
    await finish(mockCalls[0]);
    const uriA = getWindowSnapshot('a').uri;
    useLockStore.setState({ locked: true });
    expect(mockDeleted).toContain(uriA);
    expect(getWindowSnapshot('a').phase).toBe('idle');
    expect(mockCalls[1].opts.shouldCancel?.()).toBe(true);
    const before = mockCalls.length;
    setWindow(owner, [it3('a'), it3('b')]); // still locked: no decrypt starts
    expect(mockCalls.length).toBe(before);
    useLockStore.setState({ locked: false });
    expect(mockCalls.length).toBe(before + 1);
  });

  it('a force wipe forgets the copies so the files are decrypted again', async () => {
    const owner = newWindowOwner();
    setWindow(owner, [it3('a')]);
    await finish(mockCalls[0]);
    expect(getWindowSnapshot('a').phase).toBe('ready');
    mockWipe?.();
    expect(mockCalls.length).toBe(2); // re-decrypt started, nothing stale served
    expect(getWindowSnapshot('a').uri).toBeNull();
  });

  it('a failed prefetch is retried when that video becomes current', async () => {
    const owner = newWindowOwner();
    setWindow(owner, [it3('a')]);
    mockCalls[0].resolve({ ok: false, reason: 'error', message: 'boom' });
    await flush();
    expect(getWindowSnapshot('a').phase).toBe('error');
    demand('a', 'enc://a');
    expect(mockCalls.length).toBe(2);
    expect(getWindowSnapshot('a').phase).toBe('decrypting');
  });

  it('a decrypt that THROWS marks the entry error and never blocks the queue', async () => {
    const owner = newWindowOwner();
    const release = demand('b', 'enc://b');
    setWindow(owner, [it3('b'), it3('c')]);
    expect(mockCalls.map((c) => c.id)).toEqual(['b']);
    mockCalls[0].reject(new Error('boom'));
    await flush();
    expect(getWindowSnapshot('b').phase).toBe('error');
    expect(getWindowSnapshot('b').detail).toContain('boom');
    // the wedged-entry regression: the neighbour prefetch must still start
    expect(mockCalls.map((c) => c.id)).toEqual(['b', 'c']);
    await finish(mockCalls[1]);
    expect(getWindowSnapshot('c').phase).toBe('ready');
    release();
  });

  describe('demanded video that does not fit', () => {
    const MIB = 1024 * 1024;

    it('no-space is surfaced with the needed and free sizes', async () => {
      const release = demand('a', 'enc://a');
      mockCalls[0].resolve({
        ok: false,
        reason: 'no-space',
        neededBytes: 900 * MIB,
        freeBytes: 100 * MIB,
      });
      await flush();
      const snap = getWindowSnapshot('a');
      expect(snap.phase).toBe('error');
      expect(snap.failure).toEqual({
        kind: 'no-space',
        neededBytes: 900 * MIB,
        freeBytes: 100 * MIB,
      });
      release();
    });

    it('a key problem is surfaced as its own failure', async () => {
      const release = demand('a', 'enc://a');
      mockCalls[0].resolve({ ok: false, reason: 'key-unavailable', message: 'x' });
      await flush();
      expect(getWindowSnapshot('a').failure).toEqual({ kind: 'key-unavailable' });
      release();
    });

    it('prefetched copies are released when the current video needs the room', async () => {
      const owner = newWindowOwner();
      setWindow(owner, [it3('a'), it3('b')]);
      await finish(mockCalls[0]);
      await finish(mockCalls[1]); // a and b ready, nobody demanded
      const uriA = getWindowSnapshot('a').uri;
      const uriB = getWindowSnapshot('b').uri;
      mockSizes.set('enc://c', 500 * MIB);
      mockFree = 400 * MIB; // c needs 500 + 64: does not fit
      const release = demand('c', 'enc://c');
      setWindow(owner, [it3('c'), it3('a'), it3('b')]);
      expect(mockDeleted).toEqual(expect.arrayContaining([uriA, uriB]));
      expect(mockCalls[mockCalls.length - 1].id).toBe('c');
      expect(getWindowSnapshot('a').uri).toBeNull();
      release();
    });

    it('the current video\'s own copy is never evicted', async () => {
      const release = demand('a', 'enc://a');
      await finish(mockCalls[0]);
      const uriA = getWindowSnapshot('a').uri;
      mockSizes.set('enc://c', 500 * MIB);
      mockFree = 400 * MIB;
      const owner = newWindowOwner();
      setWindow(owner, [it3('a')]);
      const releaseC = demand('c', 'enc://c');
      expect(mockDeleted).not.toContain(uriA);
      expect(getWindowSnapshot('a').phase).toBe('ready');
      releaseC();
      release();
    });
  });

  describe('size-aware budget', () => {
    const MIB = 1024 * 1024;

    it('a neighbour above the per-video cap is not prefetched, the next small one is', async () => {
      mockSizes.set('enc://big', 900 * MIB);
      const owner = newWindowOwner();
      setWindow(owner, [it3('a'), it3('big'), it3('c')]);
      await finish(mockCalls[0]); // a ready
      expect(mockCalls.map((c) => c.id)).toEqual(['a', 'c']); // big skipped
      expect(getWindowSnapshot('big').phase).toBe('idle');
    });

    it('the demanded video is attempted even when it is huge', async () => {
      mockSizes.set('enc://big', 900 * MIB);
      const release = demand('big', 'enc://big');
      expect(mockCalls.map((c) => c.id)).toEqual(['big']);
      expect(getWindowSnapshot('big').phase).toBe('decrypting');
      release();
    });

    it('copies together stay under the total cap; room returns when one leaves', async () => {
      for (const id of ['a', 'b', 'c']) {
        mockSizes.set(`enc://${id}`, 380 * MIB);
      }
      const owner = newWindowOwner();
      setWindow(owner, [it3('a'), it3('b'), it3('c')]);
      await finish(mockCalls[0]);
      await finish(mockCalls[1]);
      // 760 MiB held: a third 380 MiB copy would pass 1 GiB
      expect(mockCalls.map((c) => c.id)).toEqual(['a', 'b']);
      setWindow(owner, [it3('b'), it3('c')]); // a leaves
      expect(mockCalls.map((c) => c.id)).toEqual(['a', 'b', 'c']);
    });

    it('low free space or an unknown reading stops all prefetching', async () => {
      mockFree = 300 * MIB; // 10 MiB video would leave 290 >= 256: ok
      const owner = newWindowOwner();
      setWindow(owner, [it3('a')]);
      expect(mockCalls.map((c) => c.id)).toEqual(['a']);
      await finish(mockCalls[0]);
      mockFree = 200 * MIB;
      setWindow(owner, [it3('a'), it3('b')]);
      expect(mockCalls.map((c) => c.id)).toEqual(['a']);
      mockFree = Number.NaN;
      setWindow(owner, [it3('a'), it3('b')]);
      expect(mockCalls.map((c) => c.id)).toEqual(['a']);
    });
  });
});
