import { deleteEmptyFolder } from '../data/foldersRepo';

/**
 * 8.3.5 — deleting an empty folder row. The guard lives in the SQL: a folder
 * that owns ANY video row is never removed (and PRAGMA foreign_keys=ON would
 * refuse it anyway), and `unsorted` is the app's own pseudo folder.
 */
function fakeDb(changes: number) {
  const run = jest.fn(async () => ({ changes, lastInsertRowId: 0 }));
  return { db: { runAsync: run } as never, run };
}

describe('deleteEmptyFolder', () => {
  it('never deletes the unsorted pseudo folder, without touching the database', async () => {
    const { db, run } = fakeDb(1);
    expect(await deleteEmptyFolder(db, 'unsorted')).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('refuses an empty id', async () => {
    const { db, run } = fakeDb(1);
    expect(await deleteEmptyFolder(db, '')).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('carries the no-video guard in the statement itself', async () => {
    const { db, run } = fakeDb(1);
    expect(await deleteEmptyFolder(db, 'alb')).toBe(true);
    const [sql, params] = run.mock.calls[0] as unknown as [string, string[]];
    expect(sql).toContain('NOT EXISTS (SELECT 1 FROM videos WHERE folder_id = ?)');
    expect(sql).toContain("id <> 'unsorted'");
    expect(params).toEqual(['alb', 'alb']);
  });

  it('reports false when nothing was removed', async () => {
    const { db } = fakeDb(0);
    expect(await deleteEmptyFolder(db, 'alb')).toBe(false);
  });
});
