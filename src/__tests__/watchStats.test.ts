import {
  buildStats,
  formatWatchDuration,
  weekWindow,
  type WatchAgg,
} from '../domain/watchStats';

describe('domain/watchStats — إحصائيات المشاهدة (v6.1)', () => {
  const NOW = 1_700_000_000_000;

  const agg = (
    video_id: string,
    folder_id: string,
    display: string,
    total_ms: number,
    plays: number,
  ): WatchAgg => ({ video_id, folder_id, display, total_ms, plays });

  describe('buildStats', () => {
    it('aggregates headline numbers across all rows', () => {
      const s = buildStats([
        agg('a', 'f1', 'a.mp4', 60_000, 3),
        agg('b', 'f1', 'b.mp4', 30_000, 1),
        agg('c', 'f2', 'c.mp4', 90_000, 2),
      ]);
      expect(s.totalMs).toBe(180_000);
      expect(s.videosWatched).toBe(3);
      expect(s.sessions).toBe(6);
    });

    it('folds folders together and ranks them by watch time', () => {
      const s = buildStats([
        agg('a', 'f1', 'a.mp4', 60_000, 3),
        agg('b', 'f1', 'b.mp4', 30_000, 1),
        agg('c', 'f2', 'c.mp4', 120_000, 2),
      ]);
      expect(s.topFolders[0]).toMatchObject({ folder_id: 'f2', total_ms: 120_000 });
      expect(s.topFolders[1]).toMatchObject({ folder_id: 'f1', total_ms: 90_000 });
      // shares sum to ~1 across the two folders
      const shareSum = s.topFolders.reduce((acc, f) => acc + f.share, 0);
      expect(shareSum).toBeCloseTo(1, 5);
    });

    it('caps the lists at the limit', () => {
      const many: WatchAgg[] = Array.from({ length: 9 }, (_, i) =>
        agg(`v${i}`, `f${i}`, `v${i}.mp4`, 1000 * (i + 1), 1),
      );
      const s = buildStats(many, 5);
      expect(s.topFolders).toHaveLength(5);
      expect(s.topVideos).toHaveLength(5);
      // ranked descending
      expect(s.topVideos[0].video_id).toBe('v8');
      expect(s.topVideos[4].video_id).toBe('v4');
    });

    it('shares are 0 when nothing was watched (no NaN)', () => {
      const s = buildStats([]);
      expect(s.totalMs).toBe(0);
      expect(s.topFolders).toEqual([]);
      expect(s.topVideos).toEqual([]);
      // no division by zero anywhere
      const one = buildStats([agg('a', 'f', 'a.mp4', 0, 0)]);
      expect(one.topVideos[0].share).toBe(0);
    });

    it('renamed videos keep their display name in the ranking', () => {
      const s = buildStats([agg('a', 'f1', 'اسم مخصص', 50_000, 1)]);
      expect(s.topVideos[0].display).toBe('اسم مخصص');
    });
  });

  describe('weekWindow', () => {
    it('is a rolling 7-day window ending now', () => {
      const w = weekWindow(NOW);
      expect(w.allTime).toBe(false);
      expect(w.since).toBe(NOW - 7 * 24 * 60 * 60 * 1000);
    });

    it('never goes negative near the epoch', () => {
      expect(weekWindow(0).since).toBe(0);
    });
  });

  describe('formatWatchDuration', () => {
    it('renders Arabic unit chunks (v6.5.3 — no English m/s)', () => {
      expect(formatWatchDuration(0)).toBe('0 ث');
      expect(formatWatchDuration(42_000)).toBe('42 ث');
      expect(formatWatchDuration(95_000)).toBe('1 د 35 ث');
      expect(formatWatchDuration(3_600_000)).toBe('1 س 0 د');
      expect(formatWatchDuration(7_500_000)).toBe('2 س 5 د');
      // the exact headline the user reported («16m 54s» → «16 د 54 ث»)
      expect(formatWatchDuration(16 * 60_000 + 54_000)).toBe('16 د 54 ث');
      expect(formatWatchDuration(4 * 60_000 + 40_000)).toBe('4 د 40 ث');
    });
  });
});
