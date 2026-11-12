import { create } from 'zustand';
import {
  isPickerCarousel,
  pickBestCandidate,
  MAX_QUEUE_CONCURRENT,
  type QueueSource,
} from '../domain/downloadQueue';
import type { QueueStatus } from '../domain/downloadNotifications';
import type { VideoCandidate } from '../domain/videoUrl';
import {
  startDownload,
  startLinkDownload,
  type DownloadHandle,
  type LinkDownloadHandle,
  type LinkDownloadOutcome,
} from '../services/downloader';
import { noVideoMessage } from '../ui/downloadMessages';
import { strings } from '../ui/strings.ar';
import { useSettingsStore } from './settingsStore';
import { useUiStore } from './uiStore';

/**
 * Download queue (v5.1) — the engine behind multi-link paste, GitHub
 * multi-select and share-in.
 *
 * - Items are enqueued with either a RAW link (resolved through the cobalt
 *   chain when the item starts) or a direct candidate (GitHub files,
 *   carousel items).
 * - At most MAX_QUEUE_CONCURRENT items download at once; the rest wait.
 * - A social carousel (cobalt picker) splits into one item per video.
 * - Every item keeps its own progress + live speed; each can be cancelled
 *   or retried on its own.
 * - In-memory only: the queue survives navigation and backgrounding but a
 *   full app kill drops it (persisting half-downloaded private-store writes
 *   would need journaling; the single-link flow already covers one-offs).
 * - While anything is downloading the app-lock re-engage stays suppressed
 *   (uiStore.downloadActive), exactly like the single-link flow.
 */

// v5.7 — QueueStatus lives in domain/downloadNotifications now (the
// re-export keeps every existing import working).
export type { QueueStatus };

export type QueueItem = {
  id: string;
  source: QueueSource;
  /** The raw link (resolved when the item starts) OR a direct file URL. */
  input: string;
  /** Display label: filename, carousel item, or the link's host. */
  label: string;
  /** Direct candidate when known upfront (GitHub file, carousel item). */
  candidate?: VideoCandidate;
  /** v5.7 — this item already split its carousel tail into fresh queue
   *  entries. Failover passes re-resolve the same link and MUST NOT enqueue
   *  the tail a second time (done/failed children are not deduped). */
  carouselSplit?: boolean;
  status: QueueStatus;
  progress: number | null;
  speedBps: number | null;
  /** Human-readable failure text once status is 'failed'. */
  error: string | null;
  addedAt: number;
};

type QueueEntry = {
  input: string;
  label?: string;
  candidate?: VideoCandidate;
  source: QueueSource;
};

type EnqueueResult = { added: number; skipped: number };

type DownloadQueueState = {
  items: QueueItem[];
  /** Adds entries (skipping inputs that are already queued/downloading). */
  enqueue: (entries: readonly QueueEntry[]) => EnqueueResult;
  cancelItem: (id: string) => void;
  retryItem: (id: string) => void;
  /** Drops done/failed/cancelled items; running ones are untouched. */
  clearFinished: () => void;
  /** Cancels every queued + downloading item. */
  cancelAll: () => void;
};

let seq = 0;
const handles = new Map<string, DownloadHandle | LinkDownloadHandle>();

function nextId(): string {
  seq += 1;
  return `q${Date.now().toString(36)}-${seq}`;
}

function labelForInput(input: string): string {
  try {
    return new URL(input).hostname;
  } catch {
    return input;
  }
}

export const useDownloadQueueStore = create<DownloadQueueState>()((set, get) => {
  const patchItem = (id: string, patch: Partial<QueueItem>): void => {
    set({ items: get().items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
    if ('status' in patch) {
      useUiStore.getState().setDownloadActive(get().items.some((i) => i.status === 'downloading'));
    }
  };

  const pump = (): void => {
    const items = get().items;
    let slots = MAX_QUEUE_CONCURRENT - items.filter((i) => i.status === 'downloading').length;
    if (slots <= 0) {
      return;
    }
    for (const item of items) {
      if (slots <= 0) {
        break;
      }
      if (item.status === 'queued') {
        slots -= 1;
        void startItem(item);
      }
    }
  };

  const startItem = async (item: QueueItem): Promise<void> => {
    patchItem(item.id, { status: 'downloading', progress: null, speedBps: null, error: null });
    /** A cancel that landed while the item was mid-resolution must win
     *  over the stale outcome arriving afterwards. */
    const settle = (patch: Partial<QueueItem>): void => {
      const current = get().items.find((i) => i.id === item.id);
      if (!current || current.status === 'cancelled') {
        return;
      }
      patchItem(item.id, patch);
    };

    if (item.candidate) {
      // A direct candidate (GitHub file / carousel split item): no server
      // chain involved — the URL is already the file itself.
      const handle = startDownload(item.candidate, (ratio, speedBps) => {
        patchItem(item.id, { progress: ratio, speedBps: speedBps ?? null });
      });
      handles.set(item.id, handle);
      // v5.7 — HANDLE IDENTITY: a cancel→retry that raced this run put a NEW
      // handle in the map; this run then owns nothing. Its outcome (including
      // the cancelled patch) is dropped entirely instead of clobbering the
      // fresh run's status, and it never deletes the new handle.
      let superseded = false;
      let outcome: Awaited<DownloadHandle['result']>;
      try {
        outcome = await handle.result;
      } finally {
        if (handles.get(item.id) === handle) {
          handles.delete(item.id);
        } else {
          superseded = true;
        }
      }
      if (superseded) {
        return; // a newer run owns this item — drop the stale outcome
      }
      if (outcome.status === 'ok') {
        settle({ status: 'done', progress: 1, speedBps: null });
      } else if (outcome.status === 'cancelled') {
        settle({ status: 'cancelled' });
      } else if (outcome.status === 'no-permission') {
        settle({ status: 'failed', error: strings.downloadNoPermissionToast });
      } else {
        settle({ status: 'failed', error: outcome.error.message });
      }
      pump();
      return;
    }

    // v5.2 — raw links go through the end-to-end failover chain: the
    // servers are walked in order, and if the resolving server falls
    // MID-TRANSFER the next live server re-resolves and finishes.
    const handle = startLinkDownload(item.input, useSettingsStore.getState().cobaltServers, {
      onProgress: (ratio, speedBps) => {
        patchItem(item.id, { progress: ratio, speedBps: speedBps ?? null });
      },
      onResolved: ({ candidates }) => {
        if (isPickerCarousel(candidates)) {
          // A social carousel: this item takes the first entry (and adopts
          // its «فيديو N» label); the rest become fresh queued items — ONCE
          // (v5.7: every failover pass re-resolves the same link, and the
          // old code re-enqueued the tail each time, duplicating rows for
          // children that had already finished or failed).
          const [first, ...rest] = candidates;
          patchItem(item.id, { label: first.label });
          const alreadySplit = get().items.find((i) => i.id === item.id)?.carouselSplit === true;
          if (rest.length > 0 && !alreadySplit) {
            patchItem(item.id, { carouselSplit: true });
            get().enqueue(
              rest.map((c) => ({ input: c.url, label: c.label, candidate: c, source: item.source })),
            );
          }
        } else {
          // A tunnel download often knows the real file name — show it.
          const best = pickBestCandidate(candidates);
          if (best.filename) {
            patchItem(item.id, { label: best.filename });
          }
        }
      },
    });
    handles.set(item.id, handle);
    // v5.7 — HANDLE IDENTITY (same guard as the direct-candidate path).
    let superseded = false;
    let outcome: LinkDownloadOutcome;
    try {
      outcome = await handle.result;
    } finally {
      if (handles.get(item.id) === handle) {
        handles.delete(item.id);
      } else {
        superseded = true;
      }
    }
    if (superseded) {
      return; // a newer run owns this item — drop the stale outcome
    }
    if (outcome.status === 'ok') {
      settle({ status: 'done', progress: 1, speedBps: null });
    } else if (outcome.status === 'cancelled') {
      settle({ status: 'cancelled' });
    } else if (outcome.status === 'invalid-url') {
      settle({ status: 'failed', error: strings.downloadInvalidToast });
    } else if (outcome.status === 'no-video') {
      settle({ status: 'failed', error: noVideoMessage(outcome.reason) });
    } else if (outcome.status === 'no-permission') {
      settle({ status: 'failed', error: strings.downloadNoPermissionToast });
    } else {
      settle({ status: 'failed', error: outcome.error.message });
    }
    pump();
  };

  return {
    items: [],

    enqueue: (entries) => {
      const current = get().items;
      const activeInputs = new Set(
        current.filter((i) => i.status === 'queued' || i.status === 'downloading').map((i) => i.input),
      );
      let added = 0;
      let skipped = 0;
      const nextItems = [...current];
      for (const entry of entries) {
        const input = entry.input.trim();
        if (!input || activeInputs.has(input)) {
          skipped += 1;
          continue;
        }
        activeInputs.add(input);
        nextItems.push({
          id: nextId(),
          source: entry.source,
          input,
          label: entry.label ?? entry.candidate?.filename ?? labelForInput(input),
          candidate: entry.candidate,
          status: 'queued',
          progress: null,
          speedBps: null,
          error: null,
          addedAt: Date.now(),
        });
        added += 1;
      }
      if (added > 0) {
        set({ items: nextItems });
        pump();
        // v5.1.1 — downloads may settle while the user is back in another
        // app (share-in flow); make sure the failure/success notification
        // can actually be shown (Android 13+ POST_NOTIFICATIONS). Dynamic
        // import keeps the store free of a service-level cycle.
        void import('../services/downloadNotifications')
          .then((m) => m.ensureDownloadNotificationPermission())
          .catch(() => {});
      }
      return { added, skipped };
    },

    cancelItem: (id) => {
      const item = get().items.find((i) => i.id === id);
      if (!item || (item.status !== 'queued' && item.status !== 'downloading')) {
        return;
      }
      patchItem(id, { status: 'cancelled' });
      void handles.get(id)?.cancel();
      pump();
    },

    retryItem: (id) => {
      const item = get().items.find((i) => i.id === id);
      if (!item || (item.status !== 'failed' && item.status !== 'cancelled')) {
        return;
      }
      patchItem(id, { status: 'queued', error: null, progress: null, speedBps: null });
      pump();
    },

    clearFinished: () => {
      set({ items: get().items.filter((i) => i.status === 'queued' || i.status === 'downloading') });
      useUiStore.getState().setDownloadActive(get().items.some((i) => i.status === 'downloading'));
    },

    cancelAll: () => {
      for (const item of get().items) {
        if (item.status === 'queued' || item.status === 'downloading') {
          patchItem(item.id, { status: 'cancelled' });
          void handles.get(item.id)?.cancel();
        }
      }
      pump();
    },
  };
});
