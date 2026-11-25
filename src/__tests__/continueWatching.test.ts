import { pickContinueVideo, startedFraction } from '@/domain/continueWatching';
import type { VideoRow } from '@/data/types';

const v = (o: Partial<VideoRow>): VideoRow =>
  ({ id: 'a', watched_ms: 0, duration_ms: 100000, seen_at: null, is_missing: 0, is_hidden: 0, storage: 'gallery', is_private: 0, ...o }) as unknown as VideoRow;

describe('continueWatching', () => {
  it('fraction is null when unstarted or finished', () => {
    expect(startedFraction(v({}))).toBeNull();
    expect(startedFraction(v({ watched_ms: 99000 }))).toBeNull();
    expect(startedFraction(v({ watched_ms: 25000 }))).toBeCloseTo(0.25);
  });
  it('picks the most recently seen started video', () => {
    const list = [v({ id: 'a', watched_ms: 1000, seen_at: 5 }), v({ id: 'b', watched_ms: 1000, seen_at: 9 }), v({ id: 'c' })];
    expect(pickContinueVideo(list)?.id).toBe('b');
  });
  it('returns null when nothing started', () => {
    expect(pickContinueVideo([v({})])).toBeNull();
  });
});
