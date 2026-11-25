import {
  buildDuplicateGroups,
  candidateGroups,
  defaultKeepId,
  extraIds,
  samplePositions,
  SAMPLE_BYTES,
} from '../domain/duplicates';
import type { VideoRow } from '../data/types';

function v(id: string, o: Partial<VideoRow> = {}): VideoRow {
  return {
    id,
    uri: `content://${id}`,
    filename: `${id}.mp4`,
    folder_id: 'f',
    storage: 'gallery',
    duration_ms: 10_000,
    width: 1080,
    height: 1920,
    file_created_at: 100,
    file_modified_at: null,
    added_to_library_at: 100,
    is_missing: 0,
    is_hidden: 0,
    is_private: 0,
    watched_ms: 0,
    is_seen: 0,
    seen_at: null,
    liked: 0,
    liked_at: null,
    playback_rate: 1,
    playback_rate_custom: 0,
    category: null,
    custom_name: null,
    size_bytes: 5000,
    ...o,
  } as VideoRow;
}

describe('duplicates', () => {
  it('samples start, middle and end; small files whole', () => {
    expect(samplePositions(0)).toEqual([]);
    expect(samplePositions(1000)).toEqual([{ position: 0, length: 1000 }]);
    const size = 10_000_000;
    const s = samplePositions(size);
    expect(s).toHaveLength(3);
    expect(s[0].position).toBe(0);
    expect(s[2].position + s[2].length).toBe(size);
    expect(s[1].position).toBeGreaterThan(SAMPLE_BYTES);
    expect(s[1].position + s[1].length).toBeLessThan(size - SAMPLE_BYTES);
  });

  it('candidates need equal size, duration and resolution; hidden/missing/unmeasured are skipped', () => {
    const groups = candidateGroups([
      v('a'),
      v('b'),
      v('c', { size_bytes: 6000 }),
      v('d', { width: 720 }),
      v('e', { is_hidden: 1 }),
      v('f2', { is_missing: 1 }),
      v('g', { size_bytes: null }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('splits by fingerprint and ignores videos without one', () => {
    const cands = [[v('a'), v('b'), v('c'), v('d')]];
    const fp = new Map([
      ['a', 'X'],
      ['b', 'X'],
      ['c', 'Y'],
    ]);
    const groups = buildDuplicateGroups(cands, fp);
    expect(groups).toHaveLength(1);
    expect(groups[0].videos.map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('keeps the oldest by default and lists the rest as extras', () => {
    const older = v('o', { file_created_at: 10 });
    const newer = v('n', { file_created_at: 20 });
    expect(defaultKeepId([newer, older])).toBe('o');
    const [g] = buildDuplicateGroups([[newer, older]], new Map([['o', 'X'], ['n', 'X']]));
    expect(g.keepId).toBe('o');
    expect(extraIds(g)).toEqual(['n']);
  });
});
