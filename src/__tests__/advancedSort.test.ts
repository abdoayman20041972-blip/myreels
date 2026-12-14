import { FOLDER_SORT_OPTIONS, parseFolderSortMode, sortFolderVideos } from '@/domain/advancedSort';

const v = (id: string, o: Partial<{ d: number; s: number | null; t: number }> = {}) => ({
  id,
  filename: id,
  file_created_at: o.t ?? 1,
  duration_ms: o.d ?? 1000,
  size_bytes: o.s === undefined ? 100 : o.s,
});

describe('sortFolderVideos', () => {
  const list = [v('a', { d: 3000, s: 50 }), v('b', { d: 1000, s: 300 }), v('c', { d: 2000, s: null })];
  it('shortest orders by ascending duration', () => {
    expect(sortFolderVideos(list, 'shortest').map((x) => x.id)).toEqual(['b', 'c', 'a']);
  });
  it('longest uses the base duration sort', () => {
    expect(sortFolderVideos(list, 'duration').map((x) => x.id)).toEqual(['a', 'c', 'b']);
  });
  it('largest / smallest put unknown sizes last', () => {
    expect(sortFolderVideos(list, 'largest').map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(sortFolderVideos(list, 'smallest').map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });
  it('mostPlayed uses watch totals, unplayed last', () => {
    const totals = new Map([['c', 900], ['a', 100]]);
    expect(sortFolderVideos(list, 'mostPlayed', { watchTotals: totals }).map((x) => x.id)).toEqual(['c', 'a', 'b']);
  });
  it('random is a permutation, stable per seed, differs across seeds', () => {
    const many = Array.from({ length: 20 }, (_, i) => v(`v${i}`));
    const a = sortFolderVideos(many, 'random', { seed: 1 }).map((x) => x.id);
    const a2 = sortFolderVideos(many, 'random', { seed: 1 }).map((x) => x.id);
    const b = sortFolderVideos(many, 'random', { seed: 2 }).map((x) => x.id);
    expect(a).toEqual(a2);
    expect(a).not.toEqual(b);
    expect([...a].sort()).toEqual(many.map((x) => x.id).sort());
  });
  it('does not mutate the input', () => {
    const copy = [...list];
    sortFolderVideos(list, 'largest');
    expect(list).toEqual(copy);
  });
  it('parses stored modes with a safe default', () => {
    expect(parseFolderSortMode('largest')).toBe('largest');
    expect(parseFolderSortMode('bogus')).toBe('newest');
    expect(parseFolderSortMode(null)).toBe('newest');
    // 8.2.0 — the nine modes he had. The per-folder manual sort was removed
    // in 120 (he reversed it): a stored 'manual' falls back to newest.
    expect(FOLDER_SORT_OPTIONS.length).toBe(9);
    expect(parseFolderSortMode('manual')).toBe('newest');
  });
});
