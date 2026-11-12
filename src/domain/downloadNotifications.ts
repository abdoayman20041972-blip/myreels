/** v5.7 — moved from state/downloadQueueStore (a type-only edge that used
 *  to be the app's ONLY domain→state import, completing a cross-layer cycle:
 *  services/downloadNotifications → domain/downloadNotifications → state).
 *  The store re-exports it for compatibility. */
export type QueueStatus = 'queued' | 'downloading' | 'done' | 'failed' | 'cancelled';

/**
 * Download-result notifications (v5.1.1) — PURE decision logic.
 *
 * The service (services/downloadNotifications.ts) watches the download
 * queue and, whenever the app is NOT in the foreground, raises a local
 * notification for each item that settles (done / failed). This module
 * keeps the decision logic side-effect-free so it can be unit-tested:
 *
 *  - collectSettlements(): diff of queue statuses — which items settled
 *    since the last snapshot, and into what.
 *  - summarize(): collapse a burst of settlements into at most two
 *    notifications (failures + successes) so a 20-link paste that fails
 *    entirely doesn't spam 20 banners.
 */

type SettlementKind = 'done' | 'failed';

export type Settlement = {
  kind: SettlementKind;
  id: string;
  /** Display label: filename or host — reused from the queue item. */
  label: string;
  /** Human-readable failure reason (null for successes). */
  error: string | null;
};

export type QueueSnapshotItem = {
  id: string;
  status: QueueStatus;
  label: string;
  error: string | null;
};

type SettlementDiff = {
  settlements: Settlement[];
  /** Statuses to remember for the next diff. */
  next: Record<string, QueueStatus>;
};

/** Statuses an item must leave behind for its settlement to be "new". */
const ACTIVE_STATUSES: readonly QueueStatus[] = ['queued', 'downloading'];

export function collectSettlements(
  prev: Record<string, QueueStatus>,
  items: readonly QueueSnapshotItem[],
): SettlementDiff {
  const settlements: Settlement[] = [];
  const next: Record<string, QueueStatus> = {};
  for (const item of items) {
    next[item.id] = item.status;
    const before = prev[item.id];
    if (before === undefined || !ACTIVE_STATUSES.includes(before)) {
      // Never tracked, or already settled before (a settled item only
      // becomes notify-able again through retry, which passes through
      // 'queued' first).
      continue;
    }
    if (item.status === 'done' || item.status === 'failed') {
      settlements.push({
        kind: item.status,
        id: item.id,
        label: item.label,
        error: item.status === 'failed' ? item.error : null,
      });
    }
  }
  return { settlements, next };
}

type NotificationSummary = {
  kind: SettlementKind;
  count: number;
  /** The most informative settlement (first failure wins: it carries the
   * reason the user needs to see). */
  lead: Settlement;
  rest: Settlement[];
};

/** Split settlements into at most two summaries: failures and successes. */
export function summarize(settlements: readonly Settlement[]): NotificationSummary[] {
  const out: NotificationSummary[] = [];
  for (const kind of ['failed', 'done'] as const) {
    const group = settlements.filter((s) => s.kind === kind);
    if (group.length === 0) {
      continue;
    }
    const [lead, ...rest] = group;
    out.push({ kind, count: group.length, lead, rest });
  }
  return out;
}
