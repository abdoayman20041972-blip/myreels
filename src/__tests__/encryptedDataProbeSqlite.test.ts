/**
 * R3 K1 — the probe's exact SQL against the REAL migrated schema (node:sqlite).
 */
import { openTestDb, type RealSqliteDb } from './helpers/sqliteDriver';
import { runMigrations } from '../data/migrations';
import * as videosRepo from '../data/videosRepo';

const mockDbRef: { current: RealSqliteDb | null } = { current: null };
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => mockDbRef.current) }));
jest.mock('expo-file-system', () => ({
  File: class {},
  Directory: class {
    exists = false;
    list() {
      return [];
    }
  },
  Paths: { document: 'doc' },
}));

const real = jest.requireActual('../services/encryptedDataProbe') as typeof import('../services/encryptedDataProbe');

let db: RealSqliteDb;
beforeEach(async () => {
  db = await openTestDb();
  mockDbRef.current = db;
  await runMigrations(db);
  await db.runAsync(`INSERT INTO folders (id, album_title, display_name, created_at) VALUES ('f','a','a',1)`);
});
afterEach(() => db.close());

async function insertVideo(id: string, encrypted: number): Promise<void> {
  await db.runAsync(
    `INSERT INTO videos (id, uri, filename, folder_id, duration_ms, file_created_at, added_to_library_at, storage, is_private, is_encrypted)
     VALUES (?, ?, ?, 'f', 1000, 1, 1, 'private', 1, ?)`,
    [id, `file:///p/${id}.mrlv`, `${id}.mp4`, encrypted],
  );
}
async function insertTrash(id: string): Promise<void> {
  await videosRepoTrashInsert(id);
}
async function videosRepoTrashInsert(id: string): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const trashRepo = require('../data/trashRepo') as typeof import('../data/trashRepo');
  await trashRepo.insertTrashItem(db, {
    video_id: id,
    trash_uri: `file:///t/${id}.mp4`,
    filename: `${id}.mp4`,
    original_storage: 'private',
    original_uri: `file:///p/${id}.mrlv`,
    size_bytes: 1,
    deleted_at: 1,
  });
}

describe('encryptedDataMayExist on the real schema', () => {
  it('a fresh migrated database with empty folders: false (a fresh install can create its key)', async () => {
    await expect(real.encryptedDataMayExist()).resolves.toBe(false);
  });
  it('plain rows only: false', async () => {
    await insertVideo('a', 0);
    await expect(real.encryptedDataMayExist()).resolves.toBe(false);
  });
  it('an encrypted row: true', async () => {
    await insertVideo('a', 1);
    await expect(real.encryptedDataMayExist()).resolves.toBe(true);
  });
  it('a trashed encrypted video keeps its is_encrypted=1 row (markMissing) and the probe sees it', async () => {
    await insertVideo('a', 1);
    await insertTrash('a');
    await videosRepo.markMissing(db, 'a');
    const row = await db.getFirstAsync<{ is_encrypted: number; is_missing: number }>(
      `SELECT is_encrypted, is_missing FROM videos WHERE id = 'a'`,
    );
    expect([row?.is_encrypted, row?.is_missing]).toEqual([1, 1]);
    await expect(real.encryptedDataMayExist()).resolves.toBe(true);
  });
  it('a trash row whose videos row is gone: true; a trash row of a plain video: false', async () => {
    await db.execAsync('PRAGMA foreign_keys=OFF');
    await insertTrash('ghost'); // no videos row at all
    await expect(real.encryptedDataMayExist()).resolves.toBe(true);
    await db.runAsync(`DELETE FROM trash_items`);
    await insertVideo('p', 0);
    await insertTrash('p');
    await expect(real.encryptedDataMayExist()).resolves.toBe(false);
  });
});
