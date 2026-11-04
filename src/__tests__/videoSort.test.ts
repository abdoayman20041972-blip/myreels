import { SORT_MODES, nextSortMode, sortVideos, partitionAppOnly, type SortMode } from '../domain/videoSort';

/**
 * Phase 5 — folder-detail sorting. 'newest' must reproduce the previous
 * hard-wired behavior (file_created_at desc) exactly; every mode must be
 * deterministic (tie-breaks) and side-effect free (input not mutated).
 */

type Item = { id: string; filename: string; file_created_at: number; duration_ms: number };

const ITEMS: Item[] = [
  { id: 'a', filename: 'بندق.mp4', file_created_at: 1000, duration_ms: 30_000 },
  { id: 'b', filename: 'أحمد.mp4', file_created_at: 3000, duration_ms: 10_000 },
  { id: 'c', filename: 'تامر.mp4', file_created_at: 2000, duration_ms: 50_000 },
];

const ids = (list: Item[]) => list.map((v) => v.id).join(',');

describe('sortVideos', () => {
  it('newest = file_created_at desc (previous default, unchanged)', () => {
    expect(ids(sortVideos(ITEMS, 'newest'))).toBe('b,c,a');
  });

  it('oldest = file_created_at asc', () => {
    expect(ids(sortVideos(ITEMS, 'oldest'))).toBe('a,c,b');
  });

  it('name = Arabic-locale filename asc', () => {
    expect(ids(sortVideos(ITEMS, 'name'))).toBe('b,a,c');
  });

  it('duration = longest first', () => {
    expect(ids(sortVideos(ITEMS, 'duration'))).toBe('c,a,b');
  });

  it('breaks same-timestamp ties by filename so the grid never shuffles', () => {
    const burst: Item[] = [
      { id: 'x2', filename: 'second.mp4', file_created_at: 500, duration_ms: 1 },
      { id: 'x1', filename: 'first.mp4', file_created_at: 500, duration_ms: 1 },
    ];
    expect(ids(sortVideos(burst, 'newest'))).toBe('x1,x2');
    expect(ids(sortVideos(burst, 'oldest'))).toBe('x1,x2');
  });

  it('sorts numerically ("2" before "10") in name mode', () => {
    const eps: Item[] = [
      { id: 'e10', filename: 'الحلقة 10.mp4', file_created_at: 1, duration_ms: 1 },
      { id: 'e2', filename: 'الحلقة 2.mp4', file_created_at: 1, duration_ms: 1 },
    ];
    expect(ids(sortVideos(eps, 'name'))).toBe('e2,e10');
  });

  it('never mutates the input array', () => {
    const input = [...ITEMS];
    sortVideos(input, 'duration');
    expect(input).toEqual(ITEMS);
  });

  it('handles an empty list in every mode', () => {
    for (const mode of SORT_MODES) {
      expect(sortVideos([], mode)).toEqual([]);
    }
  });
});

describe('nextSortMode', () => {
  it('cycles through all modes and wraps around', () => {
    const seen: SortMode[] = [];
    let mode: SortMode = 'newest';
    for (let i = 0; i <= SORT_MODES.length; i += 1) {
      seen.push(mode);
      mode = nextSortMode(mode);
    }
    expect(seen).toEqual([...SORT_MODES, 'newest']);
  });
});

describe('partitionAppOnly (v4.1 folder sectioning)', () => {
  type SectionItem = { id: string; is_private: 0 | 1 };

  it('splits gallery rows first, app-only rows second, preserving order', () => {
    const list: SectionItem[] = [
      { id: 'g1', is_private: 0 },
      { id: 'p1', is_private: 1 },
      { id: 'g2', is_private: 0 },
      { id: 'p2', is_private: 1 },
      { id: 'g3', is_private: 0 },
    ];
    const { regular, appOnly } = partitionAppOnly(list);
    expect(regular.map((v) => v.id)).toEqual(['g1', 'g2', 'g3']);
    expect(appOnly.map((v) => v.id)).toEqual(['p1', 'p2']);
  });

  it('keeps relative order inside each group (input comes from sortVideos)', () => {
    const sorted: (Item & { is_private: 0 | 1 })[] = sortVideos(ITEMS, 'newest').map((v) => ({
      ...v,
      is_private: 0 as const,
    }));
    sorted[1].is_private = 1; // the middle item becomes app-only
    const { regular, appOnly } = partitionAppOnly(sorted);
    expect(regular.map((v) => v.id)).toEqual([sorted[0].id, sorted[2].id]);
    expect(appOnly.map((v) => v.id)).toEqual([sorted[1].id]);
  });

  it('handles all-app-only, all-gallery and empty lists', () => {
    expect(partitionAppOnly([{ id: 'p', is_private: 1 }]).regular).toEqual([]);
    expect(partitionAppOnly([{ id: 'g', is_private: 0 }]).appOnly).toEqual([]);
    expect(partitionAppOnly([])).toEqual({ regular: [], appOnly: [] });
  });

  it('never mutates the input array', () => {
    const input: SectionItem[] = [
      { id: 'a', is_private: 1 },
      { id: 'b', is_private: 0 },
    ];
    partitionAppOnly(input);
    expect(input).toEqual([
      { id: 'a', is_private: 1 },
      { id: 'b', is_private: 0 },
    ]);
  });
});
