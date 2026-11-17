/**
 * v6.1 — watch-stats aggregation (PURE).
 *
 * The repo returns flat per-video aggregates (SQL GROUP BY); this module
 * shapes them into what «إحصائيات المشاهدة» renders: headline numbers, top
 * folders with share bars, and top videos — for both "this week" and
 * "all time".
 */

export type WatchAgg = {
  video_id: string;
  folder_id: string;
  display: string;
  total_ms: number;
  plays: number;
};

type RankedFolder = {
  folder_id: string;
  total_ms: number;
  /** Share of the period's total watch time, 0..1. */
  share: number;
};

type RankedVideo = WatchAgg & {
  /** Share of the period's total watch time, 0..1. */
  share: number;
};

export type WatchStats = {
  /** Total watch time in the period (ms). */
  totalMs: number;
  /** Distinct videos watched in the period. */
  videosWatched: number;
  /** Sum of play-sessions (one video watched across 3 sessions = 3). */
  sessions: number;
  topFolders: RankedFolder[];
  topVideos: RankedVideo[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** The "weekly" window: the last 7×24h (a rolling week, not a calendar one —
 *  "هذا الأسبوع" reads better as "آخر ٧ أيام" for a personal viewer). */
export function weekWindow(now: number): { since: number; allTime: false } {
  return { since: Math.max(0, now - 7 * DAY_MS), allTime: false };
}

/** Ranks and shapes raw aggregates into the render model. `limit` caps the
 *  lists (folders usually 5, videos 5). */
export function buildStats(aggs: WatchAgg[], limit = 5): WatchStats {
  const totalMs = aggs.reduce((sum, a) => sum + a.total_ms, 0);
  const sessions = aggs.reduce((sum, a) => sum + a.plays, 0);

  const byFolder = new Map<string, number>();
  for (const a of aggs) {
    byFolder.set(a.folder_id, (byFolder.get(a.folder_id) ?? 0) + a.total_ms);
  }
  const topFolders: RankedFolder[] = [...byFolder.entries()]
    .map(([folder_id, ms]) => ({
      folder_id,
      total_ms: ms,
      share: totalMs > 0 ? ms / totalMs : 0,
    }))
    .sort((a, b) => b.total_ms - a.total_ms)
    .slice(0, limit);

  const topVideos: RankedVideo[] = aggs
    .slice() // aggs arrive sorted by total_ms DESC, but never rely on it
    .sort((a, b) => b.total_ms - a.total_ms)
    .slice(0, limit)
    .map((a) => ({ ...a, share: totalMs > 0 ? a.total_ms / totalMs : 0 }));

  return {
    totalMs,
    videosWatched: aggs.length,
    sessions,
    topFolders,
    topVideos,
  };
}

/** Formats a duration in ms as compact ARABIC chunks — «16 د 54 ث»,
 * «3 س 20 د», «42 ث». v6.5.3: the English «16m 54s» units are gone; the
 * render sites flip their Text direction to RTL so the chunks read in the
 * natural Arabic order (number, then its unit). */
export function formatWatchDuration(ms: number): string {
  if (ms <= 0) {
    return '0 ث';
  }
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const seconds = Math.floor((ms % 60_000) / 1000);
  if (hours > 0) {
    return `${hours} س ${minutes} د`;
  }
  if (minutes > 0) {
    return `${minutes} د ${seconds} ث`;
  }
  return `${seconds} ث`;
}
