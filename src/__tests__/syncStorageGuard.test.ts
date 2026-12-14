/**
 * Full-review fix 8 — the sync-vs-move race, pinned against the REAL schema
 * (node:sqlite, same driver as encryptedDataProbeSqlite.test.ts):
 *
 * A row that a move made 'private' between the sync's diff and its write
 * must NOT be touched by applySync (updates / missingIds) or relinkMove —
 * the write used to re-point it at the gallery file the move then deleted.
 */
import { openTestDb, type RealSqliteDb } from './helpers/sqliteDriver';
import { runMigrations } from '../data/migrations';
import * as videosRepo from '../data/videosRepo';

let db: RealSqliteDb;

const SCAN = {
  id: 'v1',
  uri: 'file:///gallery/v1.mp4',
  filename: 'v1.mp4',
  folder_id: 'f',
  duration_ms: 1000,
  width: 100,
  height: 200,
  file_created_at: 1,
  file_modified_at: 1,
};

beforeEach(async () => {
  db = await openTestDb();
  await runMigrations(db);
  await db.runAsync(
    `INSERT INTO folders (id, album_title, display_name, created_at) VALUES ('f','a','a',1)`,
  );
  await db.runAsync(
    `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, width, height,
       file_created_at, file_modified_at, added_to_library_at, is_missing, storage)
     VALUES ('v1', ?, ?, 'f', 1000, 100, 200, 1, 1, 1, 0, 'gallery')`,
    [SCAN.uri, SCAN.filename],
  );
});
afterEach(() => db.close());

describe('applySync / relinkMove vs a just-privated row (full-review fix 1)', () => {
  it('updates and missing-flags are no-ops on a private row', async () => {
    await videosRepo.convertToPrivate(db, 'v1', {
      uri: 'file:///sandbox/vault/v1.mp4',
      filename: 'v1.mp4',
      hidden: true,
    });

    await videosRepo.applySync(db, {
      inserts: [],
      updates: [{ ...SCAN, uri: 'file:///gallery/moved-v1.mp4', file_modified_at: 2 }],
      missingIds: ['v1'],
    });

    const row = await videosRepo.getVideoById(db, 'v1');
    expect(row?.storage).toBe('private');
    expect(row?.uri).toBe('file:///sandbox/vault/v1.mp4');
    expect(row?.is_missing).toBe(0);
  });

  it('updates DO land on a row that is still a gallery row (guard is not a blanket skip)', async () => {
    await videosRepo.applySync(db, {
      inserts: [],
      updates: [{ ...SCAN, uri: 'file:///gallery/moved-v1.mp4', file_modified_at: 2 }],
      missingIds: [],
    });

    const row = await videosRepo.getVideoById(db, 'v1');
    expect(row?.storage).toBe('gallery');
    expect(row?.uri).toBe('file:///gallery/moved-v1.mp4');
  });

  it('relinkMove is a no-op on a private row (no delete, no replacement)', async () => {
    await videosRepo.convertToPrivate(db, 'v1', {
      uri: 'file:///sandbox/vault/v1.mp4',
      filename: 'v1.mp4',
      hidden: false,
      appOnly: true,
    });

    await videosRepo.relinkMove(db, 'v1', { ...SCAN, id: 'v1-new' });

    const oldRow = await videosRepo.getVideoById(db, 'v1');
    const newRow = await videosRepo.getVideoById(db, 'v1-new');
    expect(oldRow?.storage).toBe('private');
    expect(oldRow?.uri).toBe('file:///sandbox/vault/v1.mp4');
    expect(newRow).toBeNull();
  });
});
