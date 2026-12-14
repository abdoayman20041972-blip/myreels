/**
 * 8.2.0 — the per-folder MANUAL sort was REMOVED in 120 (he reversed it).
 *
 * What must still hold:
 *  - a folder left stored on 'manual' falls back to «الأحدث» cleanly, never to
 *    an empty or arbitrary list (parseFolderSortMode rejects the old value);
 *  - the orders he already saved stay in settings and stay readable, so
 *    nothing he arranged is destroyed — the app just stops offering them.
 */
import { parseFolderSortMode, sortFolderVideos } from '../domain/advancedSort';
import { loadFolderManualOrder, saveFolderManualOrder } from '../data/folderSortRepo';
import { runMigrations } from '../data/migrations';
import { openTestDb, type RealSqliteDb } from './helpers/sqliteDriver';

let mockDb: RealSqliteDb;
jest.mock('../data/db', () => ({ openDatabase: async () => mockDb }));

type Row = { id: string; filename: string; file_created_at: number; duration_ms: number };

function row(id: string, createdAt: number): Row {
  return { id, filename: `${id}.mp4`, file_created_at: createdAt, duration_ms: 1000 };
}

const ids = (list: readonly Row[]): string[] => list.map((r) => r.id);

beforeEach(async () => {
  mockDb = await openTestDb();
  await runMigrations(mockDb);
});

describe('the manual mode is gone', () => {
  it('a stored "manual" falls back to newest instead of an empty grid', () => {
    expect(parseFolderSortMode('manual')).toBe('newest');
  });

  it('the fallback sorts the folder newest-first, not empty', () => {
    const list = [row('a', 1), row('b', 3), row('c', 2)];
    const mode = parseFolderSortMode('manual');
    expect(ids(sortFolderVideos(list, mode))).toEqual(['b', 'c', 'a']);
  });

  it('a saved order is still stored and readable (nothing is destroyed)', async () => {
    await saveFolderManualOrder('f1', ['c', 'a', 'b']);
    expect(await loadFolderManualOrder('f1')).toEqual(['c', 'a', 'b']);
    // …and it is NOT applied: the folder still sorts newest-first.
    expect(parseFolderSortMode('manual')).toBe('newest');
  });

  it('a folder with no saved order reads as an empty list, never undefined', async () => {
    expect(await loadFolderManualOrder('never-touched')).toEqual([]);
  });
});
