/**
 * 8.3.4 — reading the cleanup log back to the user.
 *
 * The screen shows what the last run did: how many internal copies went, how
 * much space came back, and every row it left alone with the reason. PURE.
 */

export type CleanupSkipReasonCode =
  | 'external-missing'
  | 'size-mismatch'
  | 'row-moved'
  | 'delete-failed'
  | 'still-present'
  | 'unknown';

export type CleanupLogFacts = {
  at: number;
  deleted: number;
  bytes: number;
  remaining: number;
  skipped: { videoId: string; reason: string }[];
};

export type CleanupSkipTally = { reason: CleanupSkipReasonCode; count: number };

export type CleanupLogSummary = {
  /** Timestamp of the run, 0 when there is none. */
  at: number;
  deleted: number;
  bytes: number;
  remaining: number;
  /** Skips grouped by reason, biggest first, with the unknown ones last. */
  skipped: CleanupSkipTally[];
  skippedCount: number;
};

const KNOWN: readonly CleanupSkipReasonCode[] = [
  'external-missing',
  'size-mismatch',
  'row-moved',
  'delete-failed',
  'still-present',
];

function reasonOf(value: string): CleanupSkipReasonCode {
  return (KNOWN as readonly string[]).includes(value)
    ? (value as CleanupSkipReasonCode)
    : 'unknown';
}

export function summarizeCleanupLog(entry: CleanupLogFacts | null): CleanupLogSummary | null {
  if (!entry) {
    return null;
  }
  const counts = new Map<CleanupSkipReasonCode, number>();
  for (const item of entry.skipped) {
    const reason = reasonOf(item.reason);
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  const order = (reason: CleanupSkipReasonCode): number => {
    const index = KNOWN.indexOf(reason);
    return index < 0 ? KNOWN.length : index;
  };
  const skipped = [...counts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || order(a.reason) - order(b.reason));
  return {
    at: entry.at,
    deleted: Math.max(0, entry.deleted),
    bytes: Math.max(0, entry.bytes),
    remaining: Math.max(0, entry.remaining),
    skipped,
    skippedCount: entry.skipped.length,
  };
}
