/**
 * 8.2.0 — per-folder MANUAL video order (the tenth sort mode).
 *
 * Rules pinned here:
 *  - the order is HIS: the saved ids come first in exactly that sequence;
 *  - a video with no saved position is NEW and lands at the TOP (newest first
 *    among the new ones), so nothing is ever buried at the bottom;
 *  - the folder grid is SECTIONED (regular, then app-only), so a move swaps
 *    inside the video's own section and never jumps the divider;
 *  - the order lives under its own settings key, so switching the sort away
 *    from 'manual' keeps it.
 */

import {
  moveInSection,
  moveToInSection,
  parseFolderSortMode,
  sortFolderVideos,
} from '../domain/advancedSort';
import { loadFolderManualOrder, saveFolderManualOrder, saveFolderSort } from '../data/folderSortRepo';
import { runMigrations } from '../data/migrations';
import { openTestDb, type RealSqliteDb } from './helpers/sqliteDriver';

// The real-SQLite driver is swapped in per test (the factory is lazy, so the
// assignment in beforeEach is what every call sees).
let mockDb: RealSqliteDb;
jest.mock('../data/db', () => ({ openDatabase: async () => mockDb }));

type Row = { id: string; filename: string; file_created_at: number; duration_ms: number };

function row(id: string, createdAt: number): Row {
  return { id, filename: `${id}.mp4`, file_created_at: createdAt, duration_ms: 1000 };
}

const ids = (list: readonly Row[]): string[] => list.map((r) => r.id);

describe('manual sort (pure)', () => {
  it('is a valid stored mode', () => {
    expect(parseFolderSortMode('manual')).toBe('manual');
  });

  it('follows the saved order', () => {
    const list = [row('a', 30), row('b', 20), row('c', 10)];
    const out = sortFolderVideos(list, 'manual', { manualOrder: ['c', 'a', 'b'] });
    expect(ids(out)).toEqual(['c', 'a', 'b']);
  });

  it('puts a video with no saved position at the TOP, newest first', () => {
    const list = [row('a', 30), row('b', 20), row('new1', 5), row('new2', 50)];
    const out = sortFolderVideos(list, 'manual', { manualOrder: ['b', 'a'] });
    expect(ids(out)).toEqual(['new2', 'new1', 'b', 'a']);
  });

  it('an empty saved order leaves everything in the "new" group, newest first', () => {
    const list = [row('a', 10), row('b', 30), row('c', 20)];
    expect(ids(sortFolderVideos(list, 'manual', { manualOrder: [] }))).toEqual(['b', 'c', 'a']);
  });

  it('ignores saved ids that are no longer in the list', () => {
    const list = [row('a', 10), row('b', 30)];
    const out = sortFolderVideos(list, 'manual', { manualOrder: ['gone', 'a', 'b'] });
    expect(ids(out)).toEqual(['a', 'b']);
  });
});

describe('moveInSection (pure)', () => {
  // Displayed order: regular section first, then the app-only section.
  const list = ['r1', 'r2', 'r3', 'a1', 'a2'];
  const regular = ['r1', 'r2', 'r3'];
  const appOnly = ['a1', 'a2'];

  it('swaps with the previous/next neighbour in the same section', () => {
    expect(moveInSection(list, regular, 'r2', -1)).toEqual(['r2', 'r1', 'r3', 'a1', 'a2']);
    expect(moveInSection(list, regular, 'r2', 1)).toEqual(['r1', 'r3', 'r2', 'a1', 'a2']);
  });

  it('never crosses the section divider', () => {
    // r3 is last of the regular section: "down" is a no-op, not a swap with a1.
    expect(moveInSection(list, regular, 'r3', 1)).toBeNull();
    expect(moveInSection(list, appOnly, 'a1', -1)).toBeNull();
  });

  it('a no-op at the ends and for an id outside the section', () => {
    expect(moveInSection(list, regular, 'r1', -1)).toBeNull();
    expect(moveInSection(list, appOnly, 'a2', 1)).toBeNull();
    expect(moveInSection(list, regular, 'a1', 1)).toBeNull();
  });

  it('a saved order round-trips through the grid: display + save + re-sort', () => {
    const next = moveInSection(list, appOnly, 'a2', -1)!;
    expect(next).toEqual(['r1', 'r2', 'r3', 'a2', 'a1']);
    const rows = [row('r1', 1), row('r2', 2), row('r3', 3), row('a1', 4), row('a2', 5)];
    expect(ids(sortFolderVideos(rows, 'manual', { manualOrder: next }))).toEqual(next);
  });
});

describe('folder manual order repo (real SQLite)', () => {
  beforeEach(async () => {
    mockDb = await openTestDb();
    await runMigrations(mockDb as never);
  });

  afterEach(() => {
    mockDb.close();
  });

  it('round-trips one folder order without touching another', async () => {
    await saveFolderManualOrder('cam', ['c', 'a', 'b']);
    await saveFolderManualOrder('dl', ['z']);
    expect(await loadFolderManualOrder('cam')).toEqual(['c', 'a', 'b']);
    expect(await loadFolderManualOrder('dl')).toEqual(['z']);
    expect(await loadFolderManualOrder('nothing')).toEqual([]);
  });

  it('switching the sort away from manual KEEPS the saved order', async () => {
    await saveFolderManualOrder('cam', ['c', 'a', 'b']);
    await saveFolderSort('cam', 'newest');
    expect(await loadFolderManualOrder('cam')).toEqual(['c', 'a', 'b']);
  });

  it('corrupt or wrong-shaped data gives an empty order', async () => {
    await mockDb.runAsync("INSERT INTO settings (key, value) VALUES ('folder_manual_orders', 'oops{')");
    expect(await loadFolderManualOrder('cam')).toEqual([]);
    await mockDb.runAsync(
      "INSERT OR REPLACE INTO settings (key, value) VALUES ('folder_manual_orders', '{\"cam\": [1, \"a\", null]}')",
    );
    expect(await loadFolderManualOrder('cam')).toEqual(['a']);
  });
});

/**
 * 8.2.0 — drag-to-reorder lands the video exactly where it was dropped,
 * inside its own section, and never moves the other section's ids.
 */
describe('moveToInSection (drag)', () => {
  it('jumps several places in one drop', () => {
    const list = ['a', 'b', 'c', 'd'];
    expect(moveToInSection(list, list, 'a', 'c')).toEqual(['b', 'c', 'a', 'd']);
  });

  it('moves upwards as well as downwards', () => {
    const list = ['a', 'b', 'c', 'd'];
    expect(moveToInSection(list, list, 'd', 'b')).toEqual(['a', 'd', 'b', 'c']);
  });

  it('keeps the other section in its exact slots', () => {
    // regular a,b,c then app-only x,y — a drag inside the app-only section
    // must not disturb a,b,c.
    const list = ['a', 'b', 'c', 'x', 'y'];
    const section = ['x', 'y'];
    expect(moveToInSection(list, section, 'y', 'x')).toEqual(['a', 'b', 'c', 'y', 'x']);
  });

  it('refuses a drop across the section divider', () => {
    const list = ['a', 'b', 'x', 'y'];
    expect(moveToInSection(list, ['a', 'b'], 'a', 'x')).toBeNull();
  });

  it('refuses a no-op and unknown ids', () => {
    const list = ['a', 'b'];
    expect(moveToInSection(list, list, 'a', 'a')).toBeNull();
    expect(moveToInSection(list, list, 'a', 'zz')).toBeNull();
  });
});
