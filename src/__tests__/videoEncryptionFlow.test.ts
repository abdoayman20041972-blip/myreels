import { openTestDb } from './helpers/sqliteDriver';
import { runMigrations } from '../data/migrations';

const mockDeleted: string[] = [];
const mockFiles = new Set<string>();
let mockDb: Awaited<ReturnType<typeof openTestDb>>;
let mockResult: { ok: true } | { ok: false; reason: string; message?: string } = { ok: true };
let mockBeforeResult: (() => Promise<void>) | null = null;
let mockHoldFails = false;
let mockHydrated = true;
let mockFileSize = 1000;
const mockStateVideos = new Map<string, never>();

jest.mock('expo-file-system', () => ({
  File: class {
    uri: string;
    constructor(u: string) {
      this.uri = u;
    }
    get size(): number {
      return mockFileSize;
    }
    get exists(): boolean {
      return mockFiles.has(this.uri);
    }
  },
}));
const mockMakeThumb = jest.fn(async (_id: string, _uri: string) => true);
const mockDropEncThumb = jest.fn();
const mockSweepEncThumbs = jest.fn((_ids: ReadonlySet<string>) => 0);
jest.mock('../services/encryptedThumbs', () => ({
  makeEncryptedThumb: (id: string, uri: string) => mockMakeThumb(id, uri),
  dropEncryptedThumb: (id: string) => mockDropEncThumb(id),
  sweepEncryptedThumbs: (ids: ReadonlySet<string>) => mockSweepEncThumbs(ids),
}));
jest.mock('../data/db', () => ({ openDatabase: async () => mockDb }));
const mockDropThumbnail = jest.fn((_id: string) => true);
jest.mock('../services/thumbnails', () => ({
  getThumbnail: jest.fn(async () => 't'),
  dropThumbnail: (id: string) => mockDropThumbnail(id),
}));
jest.mock('../services/privateStore', () => ({
  deletePrivateFile: (u: string) => mockDeleted.push(u),
  // 8.3.0 — no external root in this harness: new encrypts stay beside their
  // original, which is exactly what these no-loss tests assert.
  externalVideoDir: async () => null,
}));
const mockHeld: string[] = [];
jest.mock('../services/originalHold', () => ({
  holdFile: (u: string) => {
    // Sync, like the real originalHold.holdFile (returns the parked uri).
    mockHeld.push(u);
    if (mockHoldFails) {
      return null;
    }
    return u.replace('/p/', '/hold/'); // the parked copy's new address
  },
}));
jest.mock('../services/videoCrypto', () => ({
  decryptVideoFile: async (_src: string, dst: string) => {
    if (mockResult.ok) mockFiles.add(dst);
    return mockResult;
  },
  encryptVideoFile: async (_src: string, dst: string) => {
    await mockBeforeResult?.();
    if (mockResult.ok) mockFiles.add(dst);
    return mockResult;
  },
}));
jest.mock('../state/libraryStore', () => {
  // Kept inside the factory: a top-level `let` would be wiped by its own
  // initializer, which runs after the hoisted module import.
  const hiddenListeners = new Set<any>();
  return {
    useLibraryStore: {
      getState: () => ({ videos: mockStateVideos, hydrated: mockHydrated }),
      setState: jest.fn(),
    },
    onVideosHidden: (listener: any) => {
      hiddenListeners.add(listener);
      return () => hiddenListeners.delete(listener);
    },
    __hiddenListeners: hiddenListeners,
  };
});

import {
  autoEncryptSweep,
  decryptVideoRow,
  encryptNewlyHiddenVideos,
  encryptVideoRow,
  getAutoEncryptEnabled,
  getHiddenEncryptEnabled,
  purgeEncryptedThumbnails,
  resumeHiddenEncryptQueue,
  setAutoEncryptEnabled,
  setHiddenEncryptEnabled,
} from '../services/videoEncryption';
import { getSetting } from '../data/settingsRepo';

const PENDING_KEY = 'hidden_encrypt_pending_ids';

async function seedHidden(id: string, uri: string, filename: string): Promise<void> {
  await db().runAsync(
    `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at, added_to_library_at, storage, is_private, is_hidden)
     VALUES ('${id}','${uri}','${filename}','f',1000,1,1,'private',1,1)`,
  );
  mockStateVideos.set(id, (await getVideoById(mockDb, id)) as never);
}
import { getVideoById } from '../data/videosRepo';

async function seed(): Promise<void> {
  await db().runAsync(
    `INSERT INTO folders (id, album_title, display_name, created_at) VALUES ('f','a','a',1)`,
  );
  await db().runAsync(
    `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at, added_to_library_at, storage, is_private)
     VALUES ('v','file:///p/a.mp4','a.mp4','f',1000,1,1,'private',1)`,
  );
}
const db = () => mockDb;

describe('encryptVideoRow no-loss scenarios', () => {
  beforeEach(async () => {
    // 8.2.0 — the encrypt-on-hide default is OFF; the tests below that exercise
    // it turn it on themselves, and this reset keeps them independent.
    mockDeleted.length = 0;
    mockHeld.length = 0;
    mockFileSize = 1000;
    mockStateVideos.clear();
    mockDropThumbnail.mockClear().mockReturnValue(true);
    mockFiles.clear();
    mockResult = { ok: true };
    mockBeforeResult = null;
    mockHoldFails = false;
    mockHydrated = true;
    mockDb = await openTestDb();
    await runMigrations(mockDb);
    await seed();
    await setHiddenEncryptEnabled(true);
  });

  it('success: row switched, original deleted last, cached thumbnail dropped', async () => {
    expect(await encryptVideoRow('v')).toBe('ok');
    const r = await getVideoById(mockDb, 'v');
    expect([r?.is_encrypted, r?.uri]).toEqual([1, 'file:///p/a.mrlv']);
    expect(mockDeleted).toEqual([]);
    expect(mockHeld).toEqual(['file:///p/a.mp4']);
    // no-plaintext-trace: encrypting drops the grid thumbnail (and no new
    // one is generated — the pre-encrypt getThumbnail call is gone)
    expect(mockDropThumbnail).toHaveBeenCalledWith('v');
    // the original is parked RIGHT after the switch, and the encrypted
    // thumbnail is made from the PARKED copy (no exposed-plaintext window)
    expect(mockMakeThumb).toHaveBeenCalledWith('v', 'file:///hold/a.mp4');
  });

  it('a thumbnail THROW after the switch is still ok: the row is encrypted, not a failure', async () => {
    mockMakeThumb.mockRejectedValueOnce(new Error('frame exploded'));
    expect(await encryptVideoRow('v')).toBe('ok');
    expect((await getVideoById(mockDb, 'v'))?.is_encrypted).toBe(1);
  });

  it('park failure: thumbnail falls back to the still-in-place original, row still encrypted', async () => {
    mockHoldFails = true;
    expect(await encryptVideoRow('v')).toBe('ok');
    expect((await getVideoById(mockDb, 'v'))?.is_encrypted).toBe(1);
    expect(mockMakeThumb).toHaveBeenCalledWith('v', 'file:///p/a.mp4');
  });

  it('purgeEncryptedThumbnails drops cached thumbs of encrypted rows only', async () => {
    await encryptVideoRow('v'); // 'v' now encrypted; seed() left one plain row? no: only 'v'
    await mockDb.runAsync(
      `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at, added_to_library_at, storage, is_private)
       VALUES ('w','file:///p/b.mp4','b.mp4','f',1000,1,1,'private',1)`,
    );
    mockDropThumbnail.mockClear();
    await expect(purgeEncryptedThumbnails()).resolves.toBe(1);
    expect(mockDropThumbnail).toHaveBeenCalledTimes(1);
    expect(mockDropThumbnail).toHaveBeenCalledWith('v');
    // idempotent: a second run finds nothing (mock returns false once cache is "empty")
    mockDropThumbnail.mockClear().mockReturnValue(false);
    await expect(purgeEncryptedThumbnails()).resolves.toBe(0);
  });

  it.each(['no-space', 'cancelled', 'error'] as const)(
    '%s keeps original and row',
    async (reason) => {
      mockResult = { ok: false, reason };
      expect(await encryptVideoRow('v')).toBe(reason);
      const r = await getVideoById(mockDb, 'v');
      expect([r?.is_encrypted, r?.uri]).toEqual([0, 'file:///p/a.mp4']);
      expect(mockDeleted).toEqual([]);
    },
  );

  it('G2e: a key-unavailable failure aborts and keeps the plaintext source and the row', async () => {
    mockMakeThumb.mockClear();
    mockResult = { ok: false, reason: 'error', message: 'vault master key unavailable' };
    expect(await encryptVideoRow('v')).toBe('error');
    const r = await getVideoById(mockDb, 'v');
    expect([r?.is_encrypted, r?.uri]).toEqual([0, 'file:///p/a.mp4']);
    expect(mockDeleted).toEqual([]);
    expect(mockHeld).toEqual([]); // the original is not even parked
    expect(mockMakeThumb).not.toHaveBeenCalledWith('v', 'file:///hold/a.mp4');
  });

  it('row moved while encrypting: encrypted copy dropped, original kept', async () => {
    mockBeforeResult = async () => {
      await mockDb.runAsync(`UPDATE videos SET uri = 'file:///v/a.mp4' WHERE id = 'v'`);
    };
    expect(await encryptVideoRow('v')).toBe('changed');
    expect(mockDeleted).toEqual(['file:///p/a.mrlv']);
    expect((await getVideoById(mockDb, 'v'))?.is_encrypted).toBe(0);
  });

  it('skips gallery rows and already encrypted rows', async () => {
    await mockDb.runAsync(`UPDATE videos SET storage = 'gallery' WHERE id = 'v'`);
    expect(await encryptVideoRow('v')).toBe('skipped');
  });

  it('manual decrypt: row back to plain, encrypted file deleted last; failure keeps both', async () => {
    await encryptVideoRow('v');
    mockDeleted.length = 0;
    mockResult = { ok: false, reason: 'no-space' };
    expect(await decryptVideoRow('v')).toBe('no-space');
    expect((await getVideoById(mockDb, 'v'))?.is_encrypted).toBe(1);
    expect(mockDeleted).toEqual([]);
    mockResult = { ok: true };
    mockHeld.length = 0;
    expect(await decryptVideoRow('v')).toBe('ok');
    const r = await getVideoById(mockDb, 'v');
    expect([r?.is_encrypted, r?.uri]).toEqual([0, 'file:///p/a.mp4']);
    expect(mockHeld).toEqual(['file:///p/a.mrlv']);
  });

  it('both encryption defaults are OFF; the encrypt-on-hide toggle round-trips', async () => {
    // 8.2.0 — he asked for this branch to merge WITHOUT changing how the app
    // behaves today, so encrypt-on-hide is opt-in: an untouched install hides
    // exactly as before. The scope is unchanged (newly hidden items only).
    // The DEFAULT is what matters: drop the key the shared setup writes.
    await mockDb.runAsync(`DELETE FROM settings WHERE key = 'hidden_encrypt_enabled'`);
    expect(await getAutoEncryptEnabled()).toBe(false);
    expect(await getHiddenEncryptEnabled()).toBe(false);
    await setHiddenEncryptEnabled(false);
    expect(await getHiddenEncryptEnabled()).toBe(false);
    await setHiddenEncryptEnabled(true);
    expect(await getHiddenEncryptEnabled()).toBe(true);
    await setAutoEncryptEnabled(true);
    expect(await getAutoEncryptEnabled()).toBe(true);
    await setAutoEncryptEnabled(false);
    expect(await getAutoEncryptEnabled()).toBe(false);
  });

  it('videoEncryption subscribed itself to the hidden-videos notification', () => {
    const { __hiddenListeners } = jest.requireMock('../state/libraryStore') as {
      __hiddenListeners: Set<unknown>;
    };
    expect(__hiddenListeners.size).toBe(1);
  });

  it('a newly hidden video is encrypted; the off toggle and the size limit skip it', async () => {
    await db().runAsync(`UPDATE videos SET is_hidden = 1 WHERE id = 'v'`);
    mockStateVideos.set('v', (await getVideoById(mockDb, 'v')) as never);

    // Default (on): hiding encrypts, original parked after the row switch.
    await encryptNewlyHiddenVideos(['v']);
    const v = await getVideoById(mockDb, 'v');
    expect([v?.is_encrypted, v?.uri]).toEqual([1, 'file:///p/a.mrlv']);
    expect(mockHeld).toEqual(['file:///p/a.mp4']);

    // Toggle off: a second newly hidden video stays unencrypted AND is not
    // queued (a later toggle-on must not encrypt it retroactively).
    await setHiddenEncryptEnabled(false);
    await db().runAsync(
      `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at, added_to_library_at, storage, is_private, is_hidden)
       VALUES ('w','file:///p/b.mp4','b.mp4','f',1000,1,1,'private',1,1)`,
    );
    mockStateVideos.set('w', (await getVideoById(mockDb, 'w')) as never);
    await encryptNewlyHiddenVideos(['w']);
    expect((await getVideoById(mockDb, 'w'))?.is_encrypted).toBe(0);
    expect(JSON.parse((await getSetting(mockDb, PENDING_KEY)) ?? '[]')).toEqual([]);
    await setHiddenEncryptEnabled(true);

    // Over the size limit: hidden but left unencrypted, never attempted.
    mockFileSize = Number.MAX_SAFE_INTEGER;
    await db().runAsync(
      `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at, added_to_library_at, storage, is_private, is_hidden)
       VALUES ('x','file:///p/c.mp4','c.mp4','f',1000,1,1,'private',1,1)`,
    );
    mockStateVideos.set('x', (await getVideoById(mockDb, 'x')) as never);
    await encryptNewlyHiddenVideos(['x']);
    expect((await getVideoById(mockDb, 'x'))?.is_encrypted).toBe(0);
    expect(mockFiles.has('file:///p/c.mrlv')).toBe(false);
  });

  it('a hide landing mid-pass is queued, not dropped; a failed id stays queued and a boot pass finishes it', async () => {
    await seedHidden('v2', 'file:///p/v2.mp4', 'v2.mp4');
    // While 'v' is mid-encrypt, a second hide arrives: it must be picked up.
    mockBeforeResult = async () => {
      await encryptNewlyHiddenVideos(['v2']);
      mockBeforeResult = null;
    };
    await db().runAsync(`UPDATE videos SET is_hidden = 1 WHERE id = 'v'`);
    mockStateVideos.set('v', (await getVideoById(mockDb, 'v')) as never);
    await encryptNewlyHiddenVideos(['v']);
    expect((await getVideoById(mockDb, 'v'))?.is_encrypted).toBe(1);
    expect((await getVideoById(mockDb, 'v2'))?.is_encrypted).toBe(1);
    expect(await getSetting(mockDb, PENDING_KEY)).toBe('[]');

    // A failure keeps the id queued; the boot pass finishes it later.
    await seedHidden('w', 'file:///p/b.mp4', 'b.mp4');
    mockResult = { ok: false, reason: 'error', message: 'x' };
    await encryptNewlyHiddenVideos(['w']);
    expect((await getVideoById(mockDb, 'w'))?.is_encrypted).toBe(0);
    expect(JSON.parse((await getSetting(mockDb, PENDING_KEY)) ?? '[]')).toEqual(['w']);
    // Simulated kill + reboot: the queue was persisted, resume finishes it.
    mockResult = { ok: true };
    await resumeHiddenEncryptQueue();
    expect((await getVideoById(mockDb, 'w'))?.is_encrypted).toBe(1);
    expect(await getSetting(mockDb, PENDING_KEY)).toBe('[]');
  });

  it('turning the toggle off mid-pass stops the rest immediately (they stay queued)', async () => {
    await db().runAsync(`UPDATE videos SET is_hidden = 1 WHERE id = 'v'`);
    mockStateVideos.set('v', (await getVideoById(mockDb, 'v')) as never);
    await seedHidden('v2', 'file:///p/v2.mp4', 'v2.mp4');
    // Flip the toggle while 'v' is mid-encrypt: v2 must NOT be encrypted.
    mockBeforeResult = async () => {
      await setHiddenEncryptEnabled(false);
      mockBeforeResult = null;
    };
    await encryptNewlyHiddenVideos(['v', 'v2']);
    expect((await getVideoById(mockDb, 'v'))?.is_encrypted).toBe(1);
    expect((await getVideoById(mockDb, 'v2'))?.is_encrypted).toBe(0);
    expect(JSON.parse((await getSetting(mockDb, PENDING_KEY)) ?? '[]')).toEqual(['v2']);
    // Back on: the queued remainder finishes.
    await setHiddenEncryptEnabled(true);
    await resumeHiddenEncryptQueue();
    expect((await getVideoById(mockDb, 'v2'))?.is_encrypted).toBe(1);
  });

  it('an unhydrated store skips the drain instead of dropping ids as "gone"', async () => {
    await seedHidden('v2', 'file:///p/v2.mp4', 'v2.mp4');
    mockHydrated = false;
    await encryptNewlyHiddenVideos(['v2']);
    // Not encrypted, NOT dropped: still queued for after hydration.
    expect((await getVideoById(mockDb, 'v2'))?.is_encrypted).toBe(0);
    expect(JSON.parse((await getSetting(mockDb, PENDING_KEY)) ?? '[]')).toEqual(['v2']);
    mockHydrated = true;
    await resumeHiddenEncryptQueue();
    expect((await getVideoById(mockDb, 'v2'))?.is_encrypted).toBe(1);
  });

  it('the boot resume touches ONLY persisted ids (never a migration of old media)', async () => {
    // 'v' was hidden BEFORE the feature existed: unencrypted, not queued.
    await db().runAsync(`UPDATE videos SET is_hidden = 1 WHERE id = 'v'`);
    mockStateVideos.set('v', (await getVideoById(mockDb, 'v')) as never);
    await resumeHiddenEncryptQueue();
    expect((await getVideoById(mockDb, 'v'))?.is_encrypted).toBe(0);
  });

  it('already-hidden rows are still excluded from the boot sweep (no migration)', async () => {
    await db().runAsync(`UPDATE videos SET is_hidden = 1 WHERE id = 'v'`);
    const r = await autoEncryptSweep();
    expect(r.encrypted).toBe(0);
    expect((await getVideoById(mockDb, 'v'))?.is_encrypted).toBe(0);
  });
});
