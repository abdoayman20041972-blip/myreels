/**
 * 8.3.0 — the playback-cache policy: presets, the new defaults, the
 * auto-clear switch, and a manual clear that never pulls a file from under a
 * player.
 *
 * Two halves:
 *  - the POLICY is pure (domain/playbackCache) and is exercised directly;
 *  - the LIVE behaviour (what the window decrypts, what a clear may delete) is
 *    exercised against an in-memory filesystem, so `inUseUris` is real.
 */

const mockPlay = 'file:///cache/myreels-play';
const mockFs = new Map<string, Uint8Array>();
const mockDirs = new Set<string>([mockPlay]);
const mockDecryptCalls: string[] = [];

jest.mock('expo-file-system', () => {
  class FakeFile {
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
    get size() {
      return mockFs.get(this.uri)?.length ?? 0;
    }
    create() {
      mockFs.set(this.uri, new Uint8Array(0));
    }
    delete() {
      mockFs.delete(this.uri);
    }
  }
  class FakeDirectory {
    uri: string;
    constructor(...parts: Array<string | { uri: string }>) {
      this.uri = parts
        .map((p) => (typeof p === 'string' ? p : p.uri))
        .join('/')
        .replace(/\/+/g, '/')
        .replace('file:/', 'file:///');
    }
    get exists() {
      return mockDirs.has(this.uri);
    }
    create() {
      mockDirs.add(this.uri);
    }
    list() {
      return [...mockFs.keys()]
        .filter((u) => u.startsWith(`${this.uri}/`))
        .map((u) => new FakeFile(u));
    }
  }
  return {
    File: FakeFile,
    Directory: FakeDirectory,
    FileMode: { ReadOnly: 'r', Truncate: 'w' },
    Paths: { cache: 'file:///cache', document: 'file:///doc' },
  };
});

jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));
jest.mock('../services/encryptedThumbs', () => ({
  hasEncryptedThumb: () => true,
  makeEncryptedThumb: jest.fn(async () => true),
}));
jest.mock('../services/privateStore', () => ({ privateFileExists: () => true }));
jest.mock('../services/videoCrypto', () => ({
  decryptVideoForPlayback: async (encUri: string) => {
    mockDecryptCalls.push(encUri);
    return { ok: true, uri: `file:///cache/myreels-play/${mockDecryptCalls.length}.mp4` };
  },
  deletePlaybackFile: (u: string) => void mockFs.delete(u),
  markPlaybackInUse: () => undefined,
  setSpaceReclaimer: () => undefined,
  fileBytes: () => 1024,
  freeDiskBytes: () => 50 * 1024 * 1024 * 1024,
  onForceWipe: () => () => undefined,
}));
jest.mock('../services/storageSettings', () => ({
  getPlaybackCacheConfig: async () => ({ before: 1, after: 1, warmMax: 0, autoClearOnExit: true }),
}));

import {
  PLAYBACK_CACHE_DEFAULTS,
  PLAYBACK_WINDOW_PRESETS,
  normalizePlaybackCacheConfig,
  presetIndexFor,
} from '../domain/playbackCache';
import {
  demand,
  getLiveCacheConfig,
  getPlaybackBounds,
  getWindowSnapshot,
  isAutoClearPlayCacheEnabled,
  loadPlaybackCacheConfig,
  newWindowOwner,
  resetPlaybackWindowForTests,
  setWindow,
  subscribePlaybackConfig,
  updatePlaybackWindowConfig,
  warmBeforeUnlock,
} from '../services/playbackWindow';
import { useLockStore } from '../state/lockStore';
import { useDecoyStore } from '../state/decoyStore';

/** The REAL cleaner, over the in-memory filesystem (its own in-use set). */
const realVideoCrypto = jest.requireActual('../services/videoCrypto') as {
  markPlaybackInUse: (uri: string) => void;
  cleanPlaybackTemp: (keep?: string | null, force?: boolean) => number;
};

/** Let the window's prefetches settle (the mocked decrypt resolves at once). */
const flush = async () => {
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve();
  }
};

beforeEach(() => {
  mockFs.clear();
  mockDirs.clear();
  mockDirs.add(mockPlay);
  mockDecryptCalls.length = 0;
  useLockStore.setState({ locked: true });
  useDecoyStore.setState({ active: false });
  resetPlaybackWindowForTests();
});

describe('the policy itself', () => {
  it('defaults to one video each side, no warm decrypt, auto-clear ON', () => {
    expect(PLAYBACK_CACHE_DEFAULTS).toEqual({
      before: 1,
      after: 1,
      warmMax: 0,
      autoClearOnExit: true,
    });
  });

  it('offers exactly the three presets the screen shows', () => {
    expect(PLAYBACK_WINDOW_PRESETS).toEqual([
      { before: 1, after: 1 },
      { before: 2, after: 2 },
      { before: 3, after: 3 },
    ]);
    expect(presetIndexFor({ before: 1, after: 1 })).toBe(0);
    expect(presetIndexFor({ before: 2, after: 2 })).toBe(1);
    expect(presetIndexFor({ before: 3, after: 3 })).toBe(2);
    expect(presetIndexFor({ before: 0, after: 0 })).toBe(-1);
  });

  it('clamps junk to a valid config instead of trusting it', () => {
    expect(normalizePlaybackCacheConfig({ before: 9, after: -3, warmMax: 7 })).toMatchObject({
      before: 3,
      after: 1,
      warmMax: 2,
    });
    // A width stored by the old 0/0 and 0/1 presets is lifted to the new floor,
    // so an updated install does not keep the old window with no radio picked.
    expect(normalizePlaybackCacheConfig({ before: 0, after: 1 })).toMatchObject({
      before: 1,
      after: 1,
    });
    expect(normalizePlaybackCacheConfig({ before: 0, after: 0 })).toMatchObject({
      before: 1,
      after: 1,
    });
    expect(normalizePlaybackCacheConfig(null)).toEqual(PLAYBACK_CACHE_DEFAULTS);
    expect(normalizePlaybackCacheConfig({ autoClearOnExit: false }).autoClearOnExit).toBe(false);
  });

  it('applies a change live and tells the feed', () => {
    const seen: string[] = [];
    const off = subscribePlaybackConfig(() => seen.push('changed'));
    expect(getPlaybackBounds()).toEqual({ before: 1, after: 1 });

    updatePlaybackWindowConfig({ before: 1, after: 1 });
    expect(getPlaybackBounds()).toEqual({ before: 1, after: 1 });
    expect(seen).toHaveLength(1);

    off();
    updatePlaybackWindowConfig({ before: 2, after: 2 });
    expect(seen).toHaveLength(1); // unsubscribed
    expect(getPlaybackBounds()).toEqual({ before: 2, after: 2 });
  });

  it('loads the stored policy at boot', async () => {
    await loadPlaybackCacheConfig();
    expect(getLiveCacheConfig()).toMatchObject({ before: 1, after: 1, warmMax: 0 });
    expect(isAutoClearPlayCacheEnabled()).toBe(true);
  });
});

describe('warm decrypt is OFF by default', () => {
  it('decrypts nothing while the lock screen is up with warmMax 0', () => {
    warmBeforeUnlock([{ id: 'a', encUri: 'enc://a' }]);
    expect(mockDecryptCalls).toEqual([]);
  });

  it('decrypts again the moment the user turns it on', () => {
    updatePlaybackWindowConfig({ warmMax: 1 });
    warmBeforeUnlock([{ id: 'a', encUri: 'enc://a' }]);
    expect(mockDecryptCalls).toEqual(['enc://a']);
  });

  it('a three-per-side window applies live and is clamped at three', () => {
    const seen: string[] = [];
    const off = subscribePlaybackConfig(() => seen.push('changed'));

    updatePlaybackWindowConfig({ before: 3, after: 3 });
    expect(getPlaybackBounds()).toEqual({ before: 3, after: 3 });
    expect(getLiveCacheConfig()).toMatchObject({ before: 3, after: 3 });
    expect(seen.length).toBeGreaterThan(0);

    // Four is not offered by the screen, and the policy refuses to store it.
    updatePlaybackWindowConfig({ before: 9, after: 9 });
    expect(getPlaybackBounds()).toEqual({ before: 3, after: 3 });
    off();
  });

  it('widening the window keeps the ready neighbours instead of re-decrypting them', async () => {
    useLockStore.setState({ locked: false });
    updatePlaybackWindowConfig({ before: 1, after: 1 });
    const owner = newWindowOwner();
    // The feed claims the current video and one neighbour, so the neighbour
    // really becomes a READY decrypted copy before the width changes.
    setWindow(owner, [
      { id: 'a', encUri: 'enc://a' },
      { id: 'b', encUri: 'enc://b' },
    ]);
    const release = demand('a', 'enc://a');
    await flush();
    expect(getWindowSnapshot('a').phase).toBe('ready');
    expect(getWindowSnapshot('b').phase).toBe('ready');
    const decrypted = mockDecryptCalls.length;

    updatePlaybackWindowConfig({ before: 3, after: 3 });
    await flush();
    // Widening re-queues nothing: the ready copies are still there.
    expect(getPlaybackBounds()).toEqual({ before: 3, after: 3 });
    expect(getWindowSnapshot('b').phase).toBe('ready');
    expect(mockDecryptCalls.length).toBe(decrypted);

    // The assertion above is not vacuous: a NARROWER window still releases the
    // neighbour, which then has to be decrypted again.
    updatePlaybackWindowConfig({ before: 1, after: 1 });
    await flush();
    expect(mockDecryptCalls.length).toBeGreaterThan(decrypted);
    release();
  });

  it('the warm cap stays at two even when the window widens', () => {
    updatePlaybackWindowConfig({ before: 3, after: 3, warmMax: 9 });
    expect(getLiveCacheConfig().warmMax).toBe(2);
  });

  it('turning it back off drops the cap to zero', () => {
    updatePlaybackWindowConfig({ warmMax: 2 });
    warmBeforeUnlock([{ id: 'a', encUri: 'enc://a' }]);
    expect(mockDecryptCalls).toHaveLength(1);
    updatePlaybackWindowConfig({ warmMax: 0 });
    expect(getLiveCacheConfig().warmMax).toBe(0);
  });
});

describe('auto_clear_play_cache_on_exit', () => {
  it('is ON unless the user turns it off', () => {
    expect(isAutoClearPlayCacheEnabled()).toBe(true);
    updatePlaybackWindowConfig({ autoClearOnExit: false });
    expect(isAutoClearPlayCacheEnabled()).toBe(false);
    updatePlaybackWindowConfig({ autoClearOnExit: true });
    expect(isAutoClearPlayCacheEnabled()).toBe(true);
  });
});

describe('the manual clear', () => {
  it('keeps the copy a player is holding and frees the rest', () => {
    mockFs.set(`${mockPlay}/playing.mp4`, new Uint8Array(4096));
    mockFs.set(`${mockPlay}/stale.mp4`, new Uint8Array(2048));
    realVideoCrypto.markPlaybackInUse(`${mockPlay}/playing.mp4`);

    const removed = realVideoCrypto.cleanPlaybackTemp(null, false);

    expect(removed).toBe(1);
    expect(mockFs.has(`${mockPlay}/playing.mp4`)).toBe(true);
    expect(mockFs.has(`${mockPlay}/stale.mp4`)).toBe(false);

    // A FORCE wipe (lock / background with auto-clear ON) takes everything.
    realVideoCrypto.cleanPlaybackTemp(null, true);
    expect(mockFs.has(`${mockPlay}/playing.mp4`)).toBe(false);
  });
});
