import * as videosRepo from '../data/videosRepo';
import * as foldersRepo from '../data/foldersRepo';
import * as userFoldersRepo from '../data/userFoldersRepo';
import { getGalleryLeaks, removeGalleryLeaks, setGalleryLeaks } from '../data/leakRepo';
import { runMigrations } from '../data/migrations';
import { openTestDb, type RealSqliteDb } from './helpers/sqliteDriver';

/**
 * Audit test-infrastructure commit: the FIRST real-SQL coverage for the
 * data/ layer. Every repo used to be jest-mocked in every suite that touched
 * it — the SQL itself (FK order, ON CONFLICT clauses, COALESCE semantics,
 * join/aggregation shapes) never executed anywhere. These tests run the real
 * repo functions against node:sqlite with FK ON (see helpers/sqliteDriver).
 */

async function seedFolder(db: RealSqliteDb, id: string): Promise<void> {
  await db.runAsync(
    `INSERT INTO folders (id, album_title, display_name, created_at) VALUES (?, ?, ?, 1)`,
    [id, id, id],
  );
}

type SeedVideo = {
  id: string;
  folder?: string;
  uri?: string;
  storage?: 'gallery' | 'private';
};

async function seedVideo(db: RealSqliteDb, v: SeedVideo): Promise<void> {
  await db.runAsync(
    `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at,
       added_to_library_at, storage, liked, watched_ms)
     VALUES (?, ?, ?, ?, 5000, 1, 1, ?, ?, ?)`,
    [
      v.id,
      v.uri ?? `content://media/${v.id}`,
      `${v.id}.mp4`,
      v.folder ?? 'cam',
      v.storage ?? 'gallery',
      v.id.startsWith('liked') ? 1 : 0,
      v.id.startsWith('watched') ? 9000 : 0,
    ],
  );
}

describe('videosRepo over real SQLite', () => {
  let db: RealSqliteDb;

  beforeEach(async () => {
    db = await openTestDb();
    await runMigrations(db); // v5 seed already creates the 'unsorted' folder
    await seedFolder(db, 'cam');
  });

  afterEach(() => {
    db.close();
  });

  it('applySync inserts new rows, updates existing ones and soft-misses vanished files', async () => {
    await videosRepo.applySync(db, {
      inserts: [
        {
          id: 'a1',
          uri: 'content://media/a1',
          filename: 'a1.mp4',
          folder_id: 'cam',
          duration_ms: 1000,
          width: 1080,
          height: 1920,
          file_created_at: 10,
          file_modified_at: 20,
        },
      ],
      updates: [],
      missingIds: [],
    });
    await videosRepo.applySync(db, {
      inserts: [],
      updates: [
        {
          id: 'a1',
          uri: 'content://media/a1-v2',
          filename: 'a1.mp4',
          folder_id: 'cam',
          duration_ms: 2000,
          width: 720,
          height: 1280,
          file_created_at: 10,
          file_modified_at: 99,
        },
      ],
      missingIds: [],
    });
    await videosRepo.applySync(db, { inserts: [], updates: [], missingIds: ['a1'] });

    const row = await videosRepo.getVideoById(db, 'a1');
    // The row is NEVER hard-deleted (likes/comments/watch state survive).
    expect(row).toMatchObject({
      id: 'a1',
      uri: 'content://media/a1-v2',
      duration_ms: 2000,
      is_missing: 1,
      width: 720,
    });
  });

  it('relinkMove carries user state and comments to the new asset id, drops the old row', async () => {
    await seedVideo(db, { id: 'old1', folder: 'cam' });
    await db.runAsync(
      `UPDATE videos SET liked = 1, watched_ms = 4242, is_seen = 1, seen_at = 555,
         custom_name = 'المفضلة' WHERE id = 'old1'`,
    );
    await db.runAsync(
      `INSERT INTO comments (video_id, body, created_at, updated_at) VALUES ('old1', 'تعليق', 1, 1)`,
    );

    await videosRepo.relinkMove(db, 'old1', {
      id: 'new1',
      uri: 'content://media/new1',
      filename: 'old1.mp4',
      folder_id: 'cam',
      duration_ms: 5000,
      width: 1080,
      height: 1920,
      file_created_at: 1,
      file_modified_at: 2,
    });

    expect(await videosRepo.getVideoById(db, 'old1')).toBeNull();
    const moved = await videosRepo.getVideoById(db, 'new1');
    expect(moved).toMatchObject({
      liked: 1,
      watched_ms: 4242,
      is_seen: 1,
      seen_at: 555,
      // New audit finding (re-application): the relink INSERT SELECT never
      // carried custom_name — a renamed video lost its name the moment the
      // gallery re-indexed the file under a new asset id, despite the
      // design comment promising the override "survives every rescan".
      custom_name: 'المفضلة',
    });
    const comments = await db.getAllAsync<{ video_id: string }>(
      'SELECT video_id FROM comments',
    );
    expect(comments.map((c) => String(c.video_id))).toEqual(['new1']);
  });

  it('watch events aggregate per video with the in-app display name', async () => {
    await seedVideo(db, { id: 'w1', folder: 'cam' });
    await seedVideo(db, { id: 'w2', folder: 'cam' });
    await db.runAsync(`UPDATE videos SET custom_name = 'اسم مخصص' WHERE id = 'w1'`);

    await videosRepo.recordWatchEvent(db, 'w1', 1000, 10);
    await videosRepo.recordWatchEvent(db, 'w1', 2500, 20);
    await videosRepo.recordWatchEvent(db, 'w2', 7000, 30);

    const allTime = await videosRepo.getWatchAggregatesSince(db, 0);
    expect(allTime).toEqual([
      { video_id: 'w2', folder_id: 'cam', display: 'w2.mp4', total_ms: 7000, plays: 1 },
      { video_id: 'w1', folder_id: 'cam', display: 'اسم مخصص', total_ms: 3500, plays: 2 },
    ]);

    const since = await videosRepo.getWatchAggregatesSince(db, 25);
    expect(since).toEqual([
      { video_id: 'w2', folder_id: 'cam', display: 'w2.mp4', total_ms: 7000, plays: 1 },
    ]);
  });

  it('setWatchProgress marks seen exactly once — the FIRST crossing wins seen_at', async () => {
    await seedVideo(db, { id: 's1', folder: 'cam' });

    await videosRepo.setWatchProgress(db, 's1', 100, true);
    await videosRepo.setWatchProgress(db, 's1', 500, true);

    const row = await videosRepo.getVideoById(db, 's1');
    expect(row).toMatchObject({ watched_ms: 500, is_seen: 1 });
    expect(row?.seen_at).not.toBeNull();
    const firstSeenAt = row?.seen_at;
    await videosRepo.setWatchProgress(db, 's1', 900, true);
    expect((await videosRepo.getVideoById(db, 's1'))?.seen_at).toBe(firstSeenAt);
  });

  it('getAllVideos maps NULL dimension columns and storage values faithfully', async () => {
    await db.runAsync(
      `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at,
         added_to_library_at, storage, width, height, file_modified_at)
       VALUES ('n1', 'file:///x/n1.mp4', 'n1.mp4', 'cam', 10, 1, 1, 'private', NULL, NULL, NULL)`,
    );
    const rows = await videosRepo.getAllVideos(db);
    const n1 = rows.find((r) => r.id === 'n1');
    expect(n1).toMatchObject({
      storage: 'private',
      width: null,
      height: null,
      file_modified_at: null,
    });
  });
});

describe('foldersRepo + userFoldersRepo + leakRepo over real SQLite', () => {
  let db: RealSqliteDb;

  beforeEach(async () => {
    db = await openTestDb();
    await runMigrations(db);
    await seedFolder(db, 'cam');
  });

  afterEach(() => {
    db.close();
  });

  it('upsertFolders inserts new folders and updates existing ones in place', async () => {
    await foldersRepo.upsertFolders(db, [
      { id: 'cam', album_title: 'Camera', display_name: 'الكاميرا', created_at: 5 },
      { id: 'whats', album_title: 'WhatsApp', display_name: 'واتساب', created_at: 6 },
    ]);
    let folders = await foldersRepo.getAllFolders(db);
    // (plus the migration-seeded 'unsorted' pseudo folder)
    expect(folders.map((f) => f.display_name)).toEqual(
      expect.arrayContaining(['الكاميرا', 'واتساب', 'غير مصنف']),
    );

    await foldersRepo.upsertFolders(db, [
      { id: 'whats', album_title: 'WhatsApp', display_name: 'واتساب — جديد', created_at: 6 },
    ]);
    folders = await foldersRepo.getAllFolders(db);
    expect(folders).toHaveLength(3);
    expect(folders.find((f) => f.id === 'whats')?.display_name).toBe('واتساب — جديد');
  });

  it('user folders: create with members, append respects MAX(position), delete cascades', async () => {
    await seedVideo(db, { id: 'u1', folder: 'cam' });
    await seedVideo(db, { id: 'u2', folder: 'cam' });
    await seedVideo(db, { id: 'u3', folder: 'cam' });

    await userFoldersRepo.createUserFolder(
      db,
      { id: 'uf1', name: 'مفضلاتي', icon: 'heart', created_at: 100 },
      ['u2', 'u1'],
    );
    expect(await userFoldersRepo.getUserFolderVideoIds(db, 'uf1')).toEqual(['u2', 'u1']);

    // Append continues after the current max position, dedups via the PK.
    await userFoldersRepo.addUserFolderVideos(db, 'uf1', ['u3', 'u1', 'u3']);
    expect(await userFoldersRepo.getUserFolderVideoIds(db, 'uf1')).toEqual(['u2', 'u1', 'u3']);

    await userFoldersRepo.removeUserFolderVideos(db, 'uf1', ['u1']);
    expect(await userFoldersRepo.getUserFolderVideoIds(db, 'uf1')).toEqual(['u2', 'u3']);

    await userFoldersRepo.renameUserFolder(db, 'uf1', 'أفضل المقاطع');
    await userFoldersRepo.setUserFolderIcon(db, 'uf1', 'star');
    let folders = await userFoldersRepo.getAllUserFolders(db);
    expect(folders[0]).toMatchObject({ id: 'uf1', name: 'أفضل المقاطع', icon: 'star' });

    // Deleting the folder removes its membership rows (cascade by hand —
    // the repo deletes items first, both inside one transaction).
    await userFoldersRepo.deleteUserFolder(db, 'uf1');
    expect(await userFoldersRepo.getAllUserFolders(db)).toEqual([]);
    const items = await db.getAllAsync('SELECT * FROM user_folder_items');
    expect(items).toEqual([]);
  });

  it('leak registry: round-trips entries, tolerates corrupt JSON, removes by id sets', async () => {
    await setGalleryLeaks(db, [
      { videoId: 'v1', assetId: 'a1', by: 'id' },
      { videoId: 'v2', assetId: 'a2', by: 'fingerprint' },
    ]);
    expect(await getGalleryLeaks(db)).toEqual([
      { videoId: 'v1', assetId: 'a1', by: 'id' },
      { videoId: 'v2', assetId: 'a2', by: 'fingerprint' },
    ]);

    const kept = await removeGalleryLeaks(db, { assetIds: ['a1'] });
    expect(kept).toEqual([{ videoId: 'v2', assetId: 'a2', by: 'fingerprint' }]);
    expect(await getGalleryLeaks(db)).toEqual(kept);

    // Corrupt payload degrades to an empty registry instead of throwing.
    await db.runAsync(
      `INSERT INTO settings (key, value) VALUES ('gallery_leak_entries', 'not-json{')
         ON CONFLICT(key) DO UPDATE SET value = 'not-json{'`,
    );
    expect(await getGalleryLeaks(db)).toEqual([]);
  });
});

describe('relinks keep «مجلداتي» membership + watch events (G-02, phase-5 audit)', () => {
  let db: RealSqliteDb;

  beforeEach(async () => {
    db = await openTestDb();
    await runMigrations(db);
    await seedFolder(db, 'cam');
  });

  afterEach(() => {
    db.close();
  });

  it('relinkMove moves user_folder_items (same position) and watch_events to the new id', async () => {
    await seedVideo(db, { id: 'm1', folder: 'cam' });
    await seedVideo(db, { id: 'm2', folder: 'cam' });
    await userFoldersRepo.createUserFolder(
      db,
      { id: 'ufg2', name: 'قائمتي', icon: 'heart', created_at: 1 },
      ['m2', 'm1'],
    );
    await videosRepo.recordWatchEvent(db, 'm1', 1200, 10);
    await videosRepo.recordWatchEvent(db, 'm1', 800, 20);

    await videosRepo.relinkMove(db, 'm1', {
      id: 'm1-new',
      uri: 'content://media/m1-new',
      filename: 'm1.mp4',
      folder_id: 'cam',
      duration_ms: 5000,
      width: 1080,
      height: 1920,
      file_created_at: 1,
      file_modified_at: 2,
    });

    // The membership survived WITH its add order (position is untouched).
    expect(await userFoldersRepo.getUserFolderVideoIds(db, 'ufg2')).toEqual(['m2', 'm1-new']);
    // The watch stats followed the new id — no orphaned rows left behind.
    const events = await db.getAllAsync<{ video_id: string }>(
      'SELECT video_id FROM watch_events ORDER BY occurred_at ASC',
    );
    expect(events.map((e) => String(e.video_id))).toEqual(['m1-new', 'm1-new']);
  });

  it('relinkMove keeps ONE membership row when the new id already sits in the same folder', async () => {
    await seedVideo(db, { id: 'dup-old', folder: 'cam' });
    await seedVideo(db, { id: 'keeper', folder: 'cam' });
    // The membership already holds the target id (a stale id-only member —
    // user_folder_items has NO FK on video_id, so this needs no videos row).
    // Relinking old→new must not blow up on the (folder_id, video_id) PK.
    await userFoldersRepo.createUserFolder(
      db,
      { id: 'ufdup', name: 'مكرر', icon: 'star', created_at: 1 },
      ['dup-new', 'keeper', 'dup-old'],
    );

    await videosRepo.relinkMove(db, 'dup-old', {
      id: 'dup-new',
      uri: 'content://media/dup-new',
      filename: 'dup-old.mp4',
      folder_id: 'cam',
      duration_ms: 5000,
      width: 1080,
      height: 1920,
      file_created_at: 1,
      file_modified_at: 2,
    });

    // UPDATE OR IGNORE refused to move the (folder, dup-new) row onto the
    // existing membership; the follow-up DELETE dropped the stale one —
    // exactly one row remains, no PK crash, order kept.
    expect(await userFoldersRepo.getUserFolderVideoIds(db, 'ufdup')).toEqual([
      'dup-new',
      'keeper',
    ]);
  });

  it('relinkToGallery moves user_folder_items and watch_events as well', async () => {
    await seedVideo(db, { id: 'pold', folder: 'cam', storage: 'private' });
    await db.runAsync(`UPDATE videos SET is_private = 1 WHERE id = 'pold'`);
    await userFoldersRepo.createUserFolder(
      db,
      { id: 'ufp', name: 'خاصة', icon: 'flame', created_at: 1 },
      ['pold'],
    );
    await videosRepo.recordWatchEvent(db, 'pold', 300, 5);

    await videosRepo.relinkToGallery(db, 'pold', {
      id: 'pnew',
      uri: 'content://media/pnew',
      filename: 'pold.mp4',
      folder_id: 'cam',
      duration_ms: 5000,
      width: 1080,
      height: 1920,
      file_created_at: 1,
      file_modified_at: 2,
    });

    expect(await userFoldersRepo.getUserFolderVideoIds(db, 'ufp')).toEqual(['pnew']);
    const events = await db.getAllAsync<{ video_id: string }>('SELECT video_id FROM watch_events');
    expect(events.map((e) => String(e.video_id))).toEqual(['pnew']);
  });
  it('relinkToGallery survives a sync-inserted row for the new asset id', async () => {
    await seedVideo(db, { id: 'pold2', folder: 'cam', storage: 'private' });
    await seedVideo(db, { id: 'pnew2', folder: 'cam' });
    await videosRepo.relinkToGallery(db, 'pold2', {
      id: 'pnew2',
      uri: 'content://media/pnew2',
      filename: 'pold2.mp4',
      folder_id: 'cam',
      duration_ms: 5000,
      width: 1080,
      height: 1920,
      file_created_at: 1,
      file_modified_at: 2,
    });
    expect(await videosRepo.getVideoById(db, 'pold2')).toBeNull();
    expect((await videosRepo.getVideoById(db, 'pnew2'))?.storage).toBe('gallery');
  });
});
