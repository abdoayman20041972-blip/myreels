/**
 * PART-2 audit tests (Phase 11 — highest-value coverage gaps from the
 * coverage run): the three 0%-line modules.
 *
 *  - commentsRepo: the ONLY data/ repo never executed against real SQLite
 *    (every suite jest-mocked it). Runs the real SQL here — ordering, join
 *    flags, aggregation shape.
 *  - playerRegistry: the identity-guarded removal that keeps recycled feed
 *    cells from killing the live player (V-08).
 *  - permissions: the video-permission state mapping, including the
 *    granted-but-accessPrivileges=none trap and the Android 14 picker guard.
 */
import * as commentsRepo from '../data/commentsRepo';
import { runMigrations } from '../data/migrations';
import { openTestDb, type RealSqliteDb } from './helpers/sqliteDriver';
import { removePlayerIfCurrent } from '../domain/playerRegistry';
import {
  hasVideoPermission,
  readVideoPermission,
  requestVideoPermission,
  presentPermissionsPicker,
} from '../services/permissions';

// ── commentsRepo against REAL SQLite ───────────────────────────────────────

let db: RealSqliteDb;

beforeAll(async () => {
  db = await openTestDb();
  await runMigrations(db);
  await db.runAsync(
    `INSERT INTO folders (id, album_title, display_name, created_at) VALUES ('cam', 'Camera', 'الكاميرا', 1)`,
  );
  await db.runAsync(
    `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at,
       added_to_library_at, storage, liked, watched_ms)
     VALUES ('v1', 'content://v1', 'one.mp4', 'cam', 5000, 1, 1, 'gallery', 0, 0),
            ('v2', 'content://v2', 'two.mp4', 'cam', 5000, 1, 1, 'gallery', 0, 0)`,
  );
});

afterAll(async () => {
  db.close();
});

describe('commentsRepo — real SQL', () => {
  // Each test owns its rows, so the suite passes in any (random) order.
  beforeEach(async () => {
    await db.runAsync(`DELETE FROM comments`);
    await db.runAsync(`UPDATE videos SET is_hidden = 0`);
  });

  it('addComment mints ids, listForVideo returns oldest first', async () => {
    const first = await commentsRepo.addComment(db, 'v1', 'أول تعليق');
    const second = await commentsRepo.addComment(db, 'v1', 'ثاني تعليق');
    const third = await commentsRepo.addComment(db, 'v2', 'على الفيديو الآخر');

    expect(first.id).toBeGreaterThan(0);
    expect(second.id).toBe(first.id + 1);

    const list = await commentsRepo.listForVideo(db, 'v1');
    expect(list.map((c) => c.body)).toEqual(['أول تعليق', 'ثاني تعليق']);
    expect(list[0].video_id).toBe('v1');

    void third;
  });

  it('updateComment rewrites the body; deleteComment removes exactly one', async () => {
    const a = await commentsRepo.addComment(db, 'v1', 'قبل');
    const b = await commentsRepo.addComment(db, 'v1', 'يبقى');

    await commentsRepo.updateComment(db, a.id, 'بعد');
    await commentsRepo.deleteComment(db, b.id);

    const list = await commentsRepo.listForVideo(db, 'v1');
    expect(list.some((c) => c.id === a.id && c.body === 'بعد')).toBe(true);
    expect(list.some((c) => c.id === b.id)).toBe(false);
  });

  it('countsByVideo groups per video (0-comment videos absent)', async () => {
    await commentsRepo.addComment(db, 'v1', 'a');
    await commentsRepo.addComment(db, 'v2', 'b');
    const counts = await commentsRepo.countsByVideo(db);
    expect(counts.v1).toBeGreaterThanOrEqual(1);
    expect(counts.v2).toBeGreaterThanOrEqual(1);
    expect(counts.v404).toBeUndefined();
  });

  it('listAllWithVideo joins the video row and maps the flags', async () => {
    await commentsRepo.addComment(db, 'v1', 'x');
    await commentsRepo.addComment(db, 'v1', 'y');
    await commentsRepo.addComment(db, 'v2', 'z');
    await db.runAsync(`UPDATE videos SET is_hidden = 1 WHERE id = 'v2'`);
    const all = await commentsRepo.listAllWithVideo(db);

    expect(all.length).toBeGreaterThanOrEqual(3);
    for (const c of all) {
      expect(c.video_filename).toMatch(/one\.mp4|two\.mp4/);
      expect(c.folder_id).toBe('cam');
    }
    const onHidden = all.find((c) => c.video_id === 'v2');
    expect(onHidden?.is_hidden).toBe(1);
    const onVisible = all.find((c) => c.video_id === 'v1');
    expect(onVisible?.is_hidden).toBe(0);
    // Newest first.
    for (let i = 1; i < all.length; i += 1) {
      expect(all[i - 1].created_at).toBeGreaterThanOrEqual(all[i].created_at);
    }
  });
});

// ── playerRegistry — identity-guarded removal ──────────────────────────────

describe('removePlayerIfCurrent (V-08)', () => {
  it('no expected instance: removes the slot unconditionally', () => {
    const registry = new Map<number, string>([[3, 'player-a']]);
    expect(removePlayerIfCurrent(registry, 3, null)).toBe(true);
    expect(registry.has(3)).toBe(false);
  });

  it('expected still in the slot: removes it', () => {
    const registry = new Map<number, string>([[3, 'player-a']]);
    expect(removePlayerIfCurrent(registry, 3, 'player-a')).toBe(true);
    expect(registry.has(3)).toBe(false);
  });

  it('a recycled cell already re-registered: the NEW player survives', () => {
    const registry = new Map<number, string>([[3, 'player-new']]);
    expect(removePlayerIfCurrent(registry, 3, 'player-old')).toBe(false);
    expect(registry.get(3)).toBe('player-new');
  });

  it('an empty slot with an expected instance is a no-op removal', () => {
    const registry = new Map<number, string>();
    expect(removePlayerIfCurrent(registry, 3, 'player-old')).toBe(false);
    expect(registry.size).toBe(0);
  });
});

// ── permissions — the state mapping ─────────────────────────────────────────

const mockSetPermissionSpy = jest.fn();

jest.mock('expo-media-library/legacy', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  presentPermissionsPickerAsync: undefined, // not on every SDK — guard path
}));
jest.mock('../state/settingsStore', () => ({
  settingsStore: {
    getState: () => ({ setPermission: mockSetPermissionSpy }),
  },
}));
jest.mock('react-native', () => ({
  Linking: { openSettings: jest.fn(async () => undefined) },
}));

const MediaLibrary = jest.requireMock('expo-media-library/legacy') as {
  getPermissionsAsync: jest.Mock;
  requestPermissionsAsync: jest.Mock;
};

function perm(partial: Record<string, unknown>): Record<string, unknown> {
  return { granted: false, canAskAgain: true, accessPrivileges: 'all', ...partial };
}

describe('permissions — video-only state mapping', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('granted + all privileges -> full grant, mirrored into the settings store', async () => {
    MediaLibrary.getPermissionsAsync.mockResolvedValue(perm({ granted: true }));
    const state = await readVideoPermission();
    expect(state).toEqual({ granted: true, limited: false, canAskAgain: true });
    expect(mockSetPermissionSpy).toHaveBeenCalledWith(state);
  });

  it('granted BUT accessPrivileges=none -> NOT granted (the trap)', async () => {
    MediaLibrary.getPermissionsAsync.mockResolvedValue(
      perm({ granted: true, accessPrivileges: 'none' }),
    );
    expect((await readVideoPermission()).granted).toBe(false);
    await expect(hasVideoPermission()).resolves.toBe(false);
  });

  it('limited access maps to limited=true, granted=true', async () => {
    MediaLibrary.requestPermissionsAsync.mockResolvedValue(
      perm({ granted: true, accessPrivileges: 'limited' }),
    );
    const state = await requestVideoPermission();
    expect(state).toEqual({ granted: true, limited: true, canAskAgain: true });
  });

  it('canAskAgain=false survives the mapping', async () => {
    MediaLibrary.getPermissionsAsync.mockResolvedValue(perm({ canAskAgain: false }));
    expect((await readVideoPermission()).canAskAgain).toBe(false);
  });

  it('hasVideoPermission: the fast boolean path treats absent privileges as all', async () => {
    MediaLibrary.getPermissionsAsync.mockResolvedValue(
      perm({ granted: true, accessPrivileges: undefined }),
    );
    await expect(hasVideoPermission()).resolves.toBe(true);
  });

  it('presentPermissionsPicker returns false when the API is not on the SDK', async () => {
    await expect(presentPermissionsPicker()).resolves.toBe(false);
  });
});
