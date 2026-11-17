import {
  fingerprintOf,
  fingerprintOfRow,
  matchNewAssetToMissing,
} from '../domain/relink';
import type { VideoRow } from '../data/types';

function row(overrides: Partial<VideoRow> & { id: string }): VideoRow {
  return {
    uri: 'file://old',
    filename: 'clip.mp4',
    folder_id: 'f1',
    storage: 'gallery' as const,
    duration_ms: 30000,
    width: 1080,
    height: 1920,
    file_created_at: 100,
    file_modified_at: 100,
    added_to_library_at: 100,
    is_missing: 1,
    is_hidden: 0,
    is_private: 0,
    watched_ms: 5000,
    is_seen: 1,
    seen_at: 999,
    liked: 1,
    liked_at: 555,
    playback_rate: 1.5,
    playback_rate_custom: 1,
    category: null,
    custom_name: null,
    ...overrides,
  };
}

describe('relink fingerprints', () => {
  it('same file content -> same fingerprint', () => {
    const a = fingerprintOf({ filename: 'clip.mp4', durationMs: 30000, width: 1080, height: 1920 });
    const b = fingerprintOfRow(row({ id: 'old' }));
    expect(a).toBe(b);
  });

  it('different dimensions -> different fingerprint', () => {
    const a = fingerprintOf({ filename: 'clip.mp4', durationMs: 30000, width: 720, height: 1920 });
    const b = fingerprintOfRow(row({ id: 'old' }));
    expect(a).not.toBe(b);
  });
});

describe('matchNewAssetToMissing', () => {
  const missing = [row({ id: 'old-1' })];

  it('exactly one candidate -> relink to that row (state carried by the caller)', () => {
    const match = matchNewAssetToMissing(
      { filename: 'clip.mp4', durationMs: 30000, width: 1080, height: 1920 },
      missing,
    );
    expect(match).not.toBeNull();
    expect(match?.id).toBe('old-1');
    // the row itself carries likes/comments/watch state to be moved
    expect(match?.liked).toBe(1);
    expect(match?.watched_ms).toBe(5000);
  });

  it('no candidates -> no relink (stays missing)', () => {
    const match = matchNewAssetToMissing(
      { filename: 'other.mp4', durationMs: 30000, width: 1080, height: 1920 },
      missing,
    );
    expect(match).toBeNull();
  });

  it('two candidates -> ambiguous, no relink', () => {
    const two = [
      row({ id: 'old-1' }),
      row({ id: 'old-2', file_created_at: 200 }),
    ];
    const match = matchNewAssetToMissing(
      { filename: 'clip.mp4', durationMs: 30000, width: 1080, height: 1920 },
      two,
    );
    expect(match).toBeNull();
  });
});
