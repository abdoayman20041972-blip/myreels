import type { VideoRow } from '../data/types';
import {
  dropLeakedInserts,
  findLeakedOriginals,
  type LeakEntry,
} from '../domain/leakScan';

/**
 * v3.2 — the gallery-leak scan (root fix for the Google-Photos exposure).
 * Pure domain tests: no mocks needed.
 */

function makeVideo(overrides: Partial<VideoRow> = {}): VideoRow {
  return {
    id: 'v1',
    uri: 'file:///x.mp4',
    filename: 'clip.mp4',
    folder_id: 'f1',
    storage: 'gallery',
    duration_ms: 30000,
    width: 1080,
    height: 1920,
    file_created_at: 1,
    file_modified_at: 1,
    added_to_library_at: 1,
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
    ...overrides,
  };
}

function asset(_id: string, filename = 'clip.mp4', durationMs = 30000) {
  return {
    filename,
    durationMs,
    width: 1080,
    height: 1920,
  };
}

describe('findLeakedOriginals', () => {
  it('detects a live original by EXACT id (the failed batch delete)', () => {
    const rows = [
      makeVideo({ id: 'A1', storage: 'private', is_private: 1, is_hidden: 0 }),
    ];
    const collected = new Map([['A1', asset('A1')]]);
    expect(findLeakedOriginals(collected, rows)).toEqual<LeakEntry[]>([
      { videoId: 'A1', assetId: 'A1', by: 'id' },
    ]);
  });

  it('detects a vault (hidden) row original too', () => {
    const rows = [makeVideo({ id: 'A2', storage: 'private', is_hidden: 1 })];
    const collected = new Map([['A2', asset('A2')]]);
    expect(findLeakedOriginals(collected, rows)).toEqual<LeakEntry[]>([
      { videoId: 'A2', assetId: 'A2', by: 'id' },
    ]);
  });

  it('detects a re-saved original by fingerprint (new asset id)', () => {
    const rows = [
      makeVideo({ id: 'old', storage: 'private', is_private: 1, filename: 'me.mov', duration_ms: 44000 }),
    ];
    const collected = new Map([['new-id', asset('new-id', 'me.mov', 44000)]]);
    expect(findLeakedOriginals(collected, rows)).toEqual<LeakEntry[]>([
      { videoId: 'old', assetId: 'new-id', by: 'fingerprint' },
    ]);
  });

  it('never flags an ambiguous fingerprint (two private candidates)', () => {
    const rows = [
      makeVideo({ id: 'p1', storage: 'private', is_private: 1, filename: 'me.mov', duration_ms: 44000 }),
      makeVideo({ id: 'p2', storage: 'private', is_private: 1, filename: 'me.mov', duration_ms: 44000 }),
    ];
    const collected = new Map([['new-id', asset('new-id', 'me.mov', 44000)]]);
    expect(findLeakedOriginals(collected, rows)).toEqual([]);
  });

  it('never treats a gallery file matching a DOWNLOAD as a leak', () => {
    const rows = [
      makeVideo({ id: 'dl_123', storage: 'private', filename: 'tiktok.mp4', duration_ms: 30000 }),
    ];
    const collected = new Map([['g1', asset('g1', 'tiktok.mp4', 30000)]]);
    expect(findLeakedOriginals(collected, rows)).toEqual([]);
  });

  it('ignores missing private rows and ordinary gallery rows', () => {
    const rows = [
      makeVideo({ id: 'A1', storage: 'private', is_private: 1, is_missing: 1 }),
      makeVideo({ id: 'B1', storage: 'gallery' }),
    ];
    const collected = new Map([
      ['A1', asset('A1')],
      ['B1', asset('B1')],
    ]);
    expect(findLeakedOriginals(collected, rows)).toEqual([]);
  });

  it('clean library: no leaks at all', () => {
    const rows = [
      makeVideo({ id: 'A1', storage: 'gallery' }),
      makeVideo({ id: 'P1', storage: 'private', is_private: 1 }), // original gone
    ];
    const collected = new Map([['A1', asset('A1')]]);
    expect(findLeakedOriginals(collected, rows)).toEqual([]);
  });
});

describe('dropLeakedInserts', () => {
  it('removes leaked assets from the insert plan (duplicate guard)', () => {
    const inserts = [
      { id: 'A1', name: 'leaked' },
      { id: 'B1', name: 'fresh' },
    ];
    const leaks: LeakEntry[] = [{ videoId: 'x', assetId: 'A1', by: 'id' }];
    expect(dropLeakedInserts(inserts, leaks)).toEqual([{ id: 'B1', name: 'fresh' }]);
  });

  it('returns a copy when there are no leaks', () => {
    const inserts = [{ id: 'A1' }];
    expect(dropLeakedInserts(inserts, [])).not.toBe(inserts);
    expect(dropLeakedInserts(inserts, [])).toEqual(inserts);
  });
});
