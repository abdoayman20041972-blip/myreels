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
let mockReclaim: (() => Promise<void>) | undefined;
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
import { appendErrorLog as appErrorLog } from '../ui/errorLog';
jest.mock('../services/videoCrypto', () => ({
  decryptVideoForPlayback: (_enc: string, id: string, opts: Deferred['opts']) =>
    new Promise((resolve, reject) => {
      mockSeq += 1;
      mockCalls.push({ id, seq: mockSeq, opts, resolve, reject });
    }),
  deletePlaybackFile: (u: string) => void mockDeleted.push(u),
  markPlaybackInUse: () => undefined,
  setSpaceReclaimer: (fn: () => Promise<void>) => {
    mockReclaim = fn;
  },
  fileBytes: (u: string) => mockSizes.get(u) ?? 10 * 1024 * 1024,
  freeDiskBytes: () => mockFree,
  onForceWipe: (cb: () => void) => {
    mockWipe = cb;
    return () => undefined;
  },
}));

import {
  clearWarmBeforeUnlock,
  demand,
  getWindowSnapshot,
  newWindowOwner,
  resetPlaybackWindowForTests,
  setWindow,
  updatePlaybackWindowConfig,
  warmBeforeUnlock,
} from '../services/playbackWindow';
import { useLockStore } from '../state/lockStore';
import { useDecoyStore } from '../state/decoyStore';
import { useWarmStore } from '../state/warmStore';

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

  describe('round 2: errors, running prefetch, swipe, reclaim', () => {
    const MIB = 1024 * 1024;

    it.each([
      ['no-space', { ok: false, reason: 'no-space', neededBytes: 9, freeBytes: 1 }],
      ['key-unavailable', { ok: false, reason: 'key-unavailable', message: 'k' }],
      ['error', { ok: false, reason: 'error', message: 'io' }],
    ])('a prefetch that ended in %s runs again when the user swipes onto it', async (_n, result) => {
      const owner = newWindowOwner();
      setWindow(owner, [it3('a')]);
      mockCalls[0].resolve(result);
      await flush();
      expect(getWindowSnapshot('a').phase).toBe('error');
      const release = demand('a', 'enc://a'); // the swipe
      expect(mockCalls.length).toBe(2);
      expect(getWindowSnapshot('a').phase).toBe('decrypting');
      expect(getWindowSnapshot('a').failure).toBeUndefined();
      await finish(mockCalls[1]);
      expect(getWindowSnapshot('a').phase).toBe('ready');
      release();
    });

    it('a RUNNING prefetch is cancelled and the current video waits for its .part to go', async () => {
      mockSizes.set('enc://c', 500 * MIB);
      const owner = newWindowOwner();
      setWindow(owner, [it3('b')]); // b prefetch running
      expect(mockCalls.map((c) => c.id)).toEqual(['b']);
      const prefetchB = mockCalls[0];
      mockFree = 400 * MIB; // c (500 MiB + margin) does not fit
      const release = demand('c', 'enc://c');
      setWindow(owner, [it3('c'), it3('b')]);
      expect(prefetchB.opts.shouldCancel?.()).toBe(true);
      // c must NOT start while b still holds its .part: it would see too little room
      expect(mockCalls.map((c) => c.id)).toEqual(['b']);
      expect(getWindowSnapshot('c').phase).toBe('decrypting');
      // b winds down (its .part is deleted by the engine), room is back
      mockFree = 2000 * MIB;
      prefetchB.resolve({ ok: false, reason: 'cancelled' });
      await flush();
      expect(mockCalls.map((c) => c.id)).toEqual(['b', 'c']);
      await finish(mockCalls[1]);
      expect(getWindowSnapshot('c').phase).toBe('ready');
      release();
    });

    it('the wait for a cancelled prefetch is bounded: it starts anyway after 3 s and logs', async () => {
      jest.useFakeTimers();
      try {
        mockSizes.set('enc://c', 500 * MIB);
        const owner = newWindowOwner();
        setWindow(owner, [it3('b')]);
        const prefetchB = mockCalls[0]; // never settles in this test
        mockFree = 400 * MIB;
        const release = demand('c', 'enc://c');
        setWindow(owner, [it3('c'), it3('b')]);
        expect(prefetchB.opts.shouldCancel?.()).toBe(true);
        expect(mockCalls.map((c) => c.id)).toEqual(['b']); // waiting
        jest.advanceTimersByTime(2900);
        expect(mockCalls.map((c) => c.id)).toEqual(['b']); // still waiting
        jest.advanceTimersByTime(200);
        expect(mockCalls.map((c) => c.id)).toEqual(['b', 'c']); // gave up waiting
        const logs = (appErrorLog as jest.Mock).mock.calls.map((x) => x[0].message as string);
        expect(logs.some((m) => m.includes('did not wind down'))).toBe(true);
        release();
      } finally {
        jest.useRealTimers();
      }
    });

    it('a prefetch that settles in time clears the wait timer (no later double start)', async () => {
      jest.useFakeTimers();
      try {
        mockSizes.set('enc://c', 500 * MIB);
        const owner = newWindowOwner();
        setWindow(owner, [it3('b')]);
        const prefetchB = mockCalls[0];
        mockFree = 400 * MIB;
        const release = demand('c', 'enc://c');
        setWindow(owner, [it3('c'), it3('b')]);
        mockFree = 2000 * MIB;
        prefetchB.resolve({ ok: false, reason: 'cancelled' });
        await Promise.resolve();
        await Promise.resolve();
        expect(mockCalls.map((c) => c.id)).toEqual(['b', 'c']);
        jest.advanceTimersByTime(5000);
        expect(mockCalls.map((c) => c.id)).toEqual(['b', 'c']);
        release();
      } finally {
        jest.useRealTimers();
      }
    });

    it('swipe: the incoming video that failed for room is retried when the outgoing demand ends', async () => {
      const owner = newWindowOwner();
      const releaseA = demand('a', 'enc://a');
      setWindow(owner, [it3('a'), it3('c')]);
      await finish(mockCalls[0]); // a ready (still demanded)
      const uriA = getWindowSnapshot('a').uri;
      mockSizes.set('enc://c', 500 * MIB);
      mockFree = 400 * MIB;
      const releaseC = demand('c', 'enc://c'); // swipe lands: both demanded for a moment
      const cCall = mockCalls[mockCalls.length - 1];
      expect(cCall.id).toBe('c');
      cCall.resolve({ ok: false, reason: 'no-space', neededBytes: 564 * MIB, freeBytes: 400 * MIB });
      await flush();
      expect(getWindowSnapshot('c').phase).toBe('error');
      const before = mockCalls.length;
      releaseA(); // outgoing page lets go of its demand
      expect(mockDeleted).toContain(uriA); // its copy is released for the room
      expect(mockCalls.length).toBe(before + 1);
      expect(mockCalls[mockCalls.length - 1].id).toBe('c');
      expect(getWindowSnapshot('c').phase).toBe('decrypting');
      releaseC();
    });

    it('no thrash after an eviction: neighbours stay out until there is room, then come back', async () => {
      const owner = newWindowOwner();
      setWindow(owner, [it3('a'), it3('b')]);
      await finish(mockCalls[0]);
      await finish(mockCalls[1]);
      mockSizes.set('enc://c', 500 * MIB);
      mockFree = 400 * MIB;
      const release = demand('c', 'enc://c');
      setWindow(owner, [it3('c'), it3('a'), it3('b')]);
      mockFree = 200 * MIB; // c's copy took the room: nothing else fits the reserve
      await finish(mockCalls[mockCalls.length - 1]); // c ready
      const calls = mockCalls.length;
      setWindow(owner, [it3('c'), it3('a'), it3('b')]); // same window again
      expect(mockCalls.length).toBe(calls); // no re-decrypt of a/b on a full disk
      mockFree = 50 * 1024 * MIB;
      setWindow(owner, [it3('c'), it3('a'), it3('b')]);
      expect(mockCalls.length).toBe(calls + 1); // room is back: one prefetch resumes
      release();
    });

    it('reclaim (share/save): releases ready copies, cancels a running prefetch and waits for it', async () => {
      const owner = newWindowOwner();
      setWindow(owner, [it3('a'), it3('b')]);
      await finish(mockCalls[0]); // a ready, b running
      const uriA = getWindowSnapshot('a').uri;
      const runningB = mockCalls[1];
      let done = false;
      const p = mockReclaim!().then(() => {
        done = true;
      });
      await flush();
      expect(mockDeleted).toContain(uriA);
      expect(runningB.opts.shouldCancel?.()).toBe(true);
      expect(done).toBe(false); // still winding down
      runningB.resolve({ ok: false, reason: 'cancelled' });
      await p;
      expect(done).toBe(true);
    });

    it('reclaim never touches the demanded video', async () => {
      const release = demand('a', 'enc://a');
      await finish(mockCalls[0]);
      const uriA = getWindowSnapshot('a').uri;
      await mockReclaim!();
      expect(mockDeleted).not.toContain(uriA);
      expect(getWindowSnapshot('a').phase).toBe('ready');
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

describe('8.2.0 — warm before the password', () => {
  beforeEach(() => {
    resetPlaybackWindowForTests();
    // 8.3.0 — pre-unlock warming is OFF by default now; these tests cover the
    // feature itself, so they switch it back on explicitly.
    updatePlaybackWindowConfig({ warmMax: 2 });
    mockCalls.length = 0;
    mockDeleted.length = 0;
    mockSizes.clear();
    mockFree = 50 * 1024 * 1024 * 1024;
    useDecoyStore.setState({ active: false });
    useLockStore.setState({ locked: false });
  });

  afterEach(() => {
    // also clears the post-unlock grace timer
    resetPlaybackWindowForTests();
    useDecoyStore.setState({ active: false });
  });

  it('decrypts the warm target while LOCKED, and a feed window is ignored', async () => {
    useLockStore.setState({ locked: true });
    // A window that arrives while locked must NOT decrypt anything.
    setWindow(newWindowOwner(), [it3('b'), it3('c')]);
    expect(mockCalls).toHaveLength(0);

    warmBeforeUnlock([it3('a')]);
    expect(mockCalls.map((c) => c.id)).toEqual(['a']);
    await finish(mockCalls[0]);
    // Prepared, but nothing is playing: it is a ready copy, not a demand.
    expect(getWindowSnapshot('a').phase).toBe('ready');
  });

  it('publishes what the lock screen shows: decrypting, then ready, then idle', async () => {
    useLockStore.setState({ locked: true });
    warmBeforeUnlock([it3('a')]);
    // The lock screen's line appears while the copy is being made.
    expect(useWarmStore.getState()).toMatchObject({ id: 'a', phase: 'decrypting' });
    await finish(mockCalls[0]);
    expect(useWarmStore.getState().phase).toBe('ready');
    clearWarmBeforeUnlock();
    expect(useWarmStore.getState()).toMatchObject({ id: null, phase: 'idle' });
  });

  it('clearing the flag wipes the plaintext', async () => {
    useLockStore.setState({ locked: true });
    warmBeforeUnlock([it3('a')]);
    const first = mockCalls[0];
    await finish(first);

    clearWarmBeforeUnlock();

    expect(mockDeleted).toContain(`plain://a-${first.seq}`);
    expect(getWindowSnapshot('a').phase).toBe('idle');
  });

  it('a decoy session wipes it the moment it starts', async () => {
    useLockStore.setState({ locked: true });
    warmBeforeUnlock([it3('a')]);
    const first = mockCalls[0];
    await finish(first);

    useDecoyStore.getState().setActive(true);

    expect(mockDeleted).toContain(`plain://a-${first.seq}`);
    expect(getWindowSnapshot('a').phase).toBe('idle');
  });

  it('caps the warm set at two and keeps the ready copy through the unlock', async () => {
    useLockStore.setState({ locked: true });
    warmBeforeUnlock([it3('a'), it3('b'), it3('c')]);
    // one decrypt at a time, and the third id never enters the window
    expect(mockCalls.map((c) => c.id)).toEqual(['a']);
    await finish(mockCalls[0]);
    expect(mockCalls.map((c) => c.id)).toEqual(['a', 'b']);
    const second = mockCalls[1];
    await finish(second);
    expect(mockCalls).toHaveLength(2);

    // The password is in: the ready copy survives (that is the point of the
    // warm-up) instead of being evicted by the next pump.
    useLockStore.setState({ locked: false });
    expect(getWindowSnapshot('a').phase).toBe('ready');

    // The feed's own window then owns the window: 'a' is in it and keeps its
    // copy, 'b' is not and is dropped.
    setWindow(newWindowOwner(), [it3('a')]);
    expect(getWindowSnapshot('a').phase).toBe('ready');
    expect(mockDeleted).toContain(`plain://b-${second.seq}`);
  });

  it('respects the budget: a warm target that cannot fit is never decrypted', async () => {
    useLockStore.setState({ locked: true });
    mockSizes.set('enc://a', 900 * 1024 * 1024);
    mockFree = 100 * 1024 * 1024;

    warmBeforeUnlock([it3('a')]);

    expect(mockCalls).toHaveLength(0);
  });
});
