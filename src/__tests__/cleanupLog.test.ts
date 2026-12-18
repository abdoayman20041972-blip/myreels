import { summarizeCleanupLog } from '../domain/cleanupLog';

const base = { at: 1_700_000_000_000, deleted: 3, bytes: 900, remaining: 1 };

describe('summarizeCleanupLog', () => {
  it('returns null when nothing has run', () => {
    expect(summarizeCleanupLog(null)).toBeNull();
  });

  it('groups the skipped rows by reason, biggest group first', () => {
    const summary = summarizeCleanupLog({
      ...base,
      skipped: [
        { videoId: 'a', reason: 'size-mismatch' },
        { videoId: 'b', reason: 'external-missing' },
        { videoId: 'c', reason: 'size-mismatch' },
      ],
    });
    expect(summary?.skippedCount).toBe(3);
    expect(summary?.skipped).toEqual([
      { reason: 'size-mismatch', count: 2 },
      { reason: 'external-missing', count: 1 },
    ]);
  });

  it('keeps an unknown reason instead of dropping the row', () => {
    const summary = summarizeCleanupLog({
      ...base,
      skipped: [{ videoId: 'a', reason: 'something-new' }],
    });
    expect(summary?.skipped).toEqual([{ reason: 'unknown', count: 1 }]);
  });

  it('never reports negative numbers', () => {
    const summary = summarizeCleanupLog({ ...base, deleted: -2, bytes: -5, remaining: -1, skipped: [] });
    expect(summary).toMatchObject({ deleted: 0, bytes: 0, remaining: 0 });
  });

  it('passes a clean run through with no skip groups', () => {
    const summary = summarizeCleanupLog({ ...base, remaining: 0, skipped: [] });
    expect(summary).toMatchObject({ deleted: 3, bytes: 900, remaining: 0, skippedCount: 0 });
  });
});
