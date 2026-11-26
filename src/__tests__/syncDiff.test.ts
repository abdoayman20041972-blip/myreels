import { planSync, type CollectedEntry } from '../domain/syncDiff';
import type { VideoRow, VideoScanInput } from '../data/types';

/**
 * Sync diff semantics (plan 5.2 + plan 4 rules), unit-tested at the pure-logic
 * level: insertion, update detection, soft-missing flagging, unsorted
 * assignment, relink consumption and the is_missing reset on reappearance.
 */

function scan(overrides: Partial<VideoScanInput> & { id: string }): VideoScanInput {
  return {
    uri: `content://media/${overrides.id}`,
    filename: `${overrides.id}.mp4`,
    folder_id: 'album-1',
    duration_ms: 30000,
    width: 1080,
    height: 1920,
    file_created_at: 1000,
    file_modified_at: 1000,
    ...overrides,
  };
}

function entry(overrides: Partial<VideoScanInput> & { id: string }, albumId: string | null = 'album-1'): CollectedEntry {
  return {
    scan: scan(overrides),
    albumId,
    albumTitle: albumId ? 'Download' : '',
  };
}

function row(overrides: Partial<VideoRow> & { id: string }): VideoRow {
  return {
    uri: `content://media/${overrides.id}`,
    filename: `${overrides.id}.mp4`,
    folder_id: 'album-1',
    storage: 'gallery' as const,
    duration_ms: 30000,
    width: 1080,
    height: 1920,
    file_created_at: 1000,
    file_modified_at: 1000,
    added_to_library_at: 900,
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

function collect(...entries: CollectedEntry[]): Map<string, CollectedEntry> {
  return new Map(entries.map((e) => [e.scan.id, e]));
}

describe('syncDiff.planSync — inserts', () => {
  it('a brand-new album asset is inserted with its album folder', () => {
    const plan = planSync(collect(entry({ id: 'new-1' })), []);
    expect(plan.inserts).toHaveLength(1);
    expect(plan.inserts[0]).toMatchObject({ id: 'new-1', folder_id: 'album-1' });
    expect(plan.updates).toHaveLength(0);
    expect(plan.missingIds).toHaveLength(0);
    expect(plan.relinks).toHaveLength(0);
  });

  it('an asset with NO album is inserted into the unsorted folder', () => {
    const plan = planSync(collect(entry({ id: 'loose', folder_id: 'unsorted' }, null)), []);
    expect(plan.inserts[0]).toMatchObject({ id: 'loose', folder_id: 'unsorted' });
  });
});

describe('syncDiff.planSync — updates', () => {
  it('unchanged rows produce no writes', () => {
    const plan = planSync(collect(entry({ id: 'same' })), [row({ id: 'same' })]);
    expect(plan.updates).toHaveLength(0);
    expect(plan.inserts).toHaveLength(0);
  });

  it('a changed uri is updated', () => {
    const plan = planSync(
      collect(entry({ id: 'moved', uri: 'content://media/moved-new' })),
      [row({ id: 'moved', uri: 'content://media/moved-old' })],
    );
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].uri).toBe('content://media/moved-new');
  });

  it('REGRESSION: a row flagged is_missing that reappears unchanged is updated (flag reset)', () => {
    // Plan 4: "if it reappears, is_missing returns to 0". Before the fix the
    // changed-field check ignored is_missing, so a restored file stayed hidden.
    const plan = planSync(collect(entry({ id: 'back' })), [row({ id: 'back', is_missing: 1 })]);
    expect(plan.updates).toHaveLength(1);
    expect(plan.missingIds).toHaveLength(0);
  });

  it('a changed duration (seconds->ms conversion upstream) is updated', () => {
    const plan = planSync(
      collect(entry({ id: 'd', duration_ms: 61000 })),
      [row({ id: 'd', duration_ms: 60000 })],
    );
    expect(plan.updates).toHaveLength(1);
  });
});

describe('syncDiff.planSync — missing', () => {
  it('a vanished row is soft-flagged exactly once', () => {
    const plan = planSync(collect(), [row({ id: 'gone' })]);
    expect(plan.missingIds).toEqual(['gone']);
  });

  it('an already-missing row is not re-flagged', () => {
    const plan = planSync(collect(), [row({ id: 'still-gone', is_missing: 1 })]);
    expect(plan.missingIds).toHaveLength(0);
  });

  it('rows are never deleted by the plan (soft flag only)', () => {
    const plan = planSync(collect(), [row({ id: 'gone', liked: 1, watched_ms: 5000 })]);
    expect(plan.missingIds).toEqual(['gone']);
    expect(plan.inserts).toHaveLength(0);
    expect(plan.relinks).toHaveLength(0);
  });
});

describe('syncDiff.planSync — relink', () => {
  it('a new asset matching a missing row by fingerprint is relinked, not inserted', () => {
    // Same filename + duration + dimensions, new asset id.
    const plan = planSync(
      collect(entry({ id: 'asset-new', uri: 'content://media/asset-new', filename: 'clip.mp4' })),
      [row({ id: 'asset-old', uri: 'content://media/asset-old', filename: 'clip.mp4', is_missing: 1,
    is_hidden: 0, liked: 1, watched_ms: 5000 })],
    );
    expect(plan.relinks).toEqual([
      { oldId: 'asset-old', scan: expect.objectContaining({ id: 'asset-new' }) },
    ]);
    expect(plan.inserts).toHaveLength(0);
    expect(plan.missingIds).toHaveLength(0);
  });

  it('two identical new assets, one missing row: one relink + one insert (no double consumption)', () => {
    const plan = planSync(
      collect(
        entry({ id: 'new-a', filename: 'clip.mp4' }),
        entry({ id: 'new-b', filename: 'clip.mp4' }),
      ),
      [row({ id: 'old-1', filename: 'clip.mp4', is_missing: 1 })],
    );
    expect(plan.relinks).toHaveLength(1);
    expect(plan.inserts).toHaveLength(1);
  });

  it('two identical missing rows, one new asset: ambiguous, no relink, plain insert', () => {
    const plan = planSync(
      collect(entry({ id: 'new-a', filename: 'clip.mp4' })),
      [
        row({ id: 'old-1', filename: 'clip.mp4', is_missing: 1 }),
        row({ id: 'old-2', filename: 'clip.mp4', is_missing: 1 }),
      ],
    );
    expect(plan.relinks).toHaveLength(0);
    expect(plan.inserts).toHaveLength(1);
    expect(plan.missingIds).toHaveLength(0); // candidates stay, already missing
  });

  it('a relinked old row is not also flagged missing', () => {
    const plan = planSync(
      collect(entry({ id: 'new-a', filename: 'clip.mp4' })),
      [row({ id: 'old-1', filename: 'clip.mp4' })], // is_missing = 0, vanished now
    );
    expect(plan.relinks).toHaveLength(1);
    expect(plan.missingIds).toHaveLength(0);
  });
});

describe('syncDiff.planSync — empty inputs', () => {
  it('empty gallery with existing rows flags everything missing', () => {
    const plan = planSync(new Map(), [row({ id: 'a' }), row({ id: 'b' })]);
    expect(plan.missingIds).toEqual(['a', 'b']);
  });

  it('empty gallery and empty DB produce an empty plan', () => {
    const plan = planSync(new Map(), []);
    expect(plan).toEqual({ inserts: [], updates: [], missingIds: [], relinks: [] });
  });
});

describe('syncDiff.planSync — trashed rows are never relink sources', () => {
  it('a new asset with the same fingerprint as a trashed row is inserted, not relinked', () => {
    const trashed = row({ id: 'old', filename: 'clip.mp4', is_missing: 1 });
    const collected = new Map([['new', entry({ id: 'new', filename: 'clip.mp4' })]]);
    const plan = planSync(collected, [trashed], new Set(['old']));
    expect(plan.relinks).toEqual([]);
    expect(plan.inserts.map((i) => i.id)).toEqual(['new']);
  });

  it('without the protection the same input relinks (regression guard)', () => {
    const trashed = row({ id: 'old', filename: 'clip.mp4', is_missing: 1 });
    const collected = new Map([['new', entry({ id: 'new', filename: 'clip.mp4' })]]);
    expect(planSync(collected, [trashed]).relinks).toHaveLength(1);
  });
});
