import { create } from 'zustand';
import {
  isPickerCarousel,
  pickBestCandidate,
  MAX_QUEUE_CONCURRENT,
  type QueueSource,
} from '../domain/downloadQueue';
import type { VideoCandidate } from '../domain/videoUrl';
import { resolveVideoOptions, startDownload, type DownloadHandle } from '../services/downloader';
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

export type QueueStatus = 'queued' | 'downloading' | 'done' | 'failed' | 'cancelled';

export type QueueItem = {
  id: string;
  source: QueueSource;
  /** The raw link (resolved when the item starts) OR a direct file URL. */
  input: string;
  /** Display label: filename, carousel item, or the link's host. */
  label: string;
  /** Direct candidate when known upfront (GitHub file, carousel item). */
  candidate?: VideoCandidate;
  status: QueueStatus;
  progress: number | null;
  speedBps: number | null;
  /** Human-readable failure text once status is 'failed'. */
  error: string | null;
  addedAt: number;
};

export type QueueEntry = {
  input: string;
  label?: string;
  candidate?: VideoCandidate;
  source: QueueSource;
};

export type EnqueueResult = { added: number; skipped: number };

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
const handles = new Map<string, DownloadHandle>();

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
    try {
      let candidate = item.candidate;
      if (!candidate) {
        const outcome = await resolveVideoOptions(item.input, useSettingsStore.getState().cobaltServers);
        if (outcome.status === 'ok') {
          if (isPickerCarousel(outcome.candidates)) {
            // A social carousel: EVERY entry is a separate video. This item
            // takes the first (and adopts its «فيديو N» label); the rest
            // become fresh queued items.
            const [first, ...rest] = outcome.candidates;
            candidate = first;
            patchItem(item.id, { label: first.label });
            if (rest.length > 0) {
              get().enqueue(
                rest.map((c) => ({ input: c.url, label: c.label, candidate: c, source: item.source })),
              );
            }
          } else {
            candidate = pickBestCandidate(outcome.candidates);
            // A tunnel download often knows the real file name — show it.
            if (candidate.filename) {
              patchItem(item.id, { label: candidate.filename });
            }
          }
        } else if (outcome.status === 'no-video') {
          patchItem(item.id, { status: 'failed', error: noVideoMessage(outcome.reason) });
          pump();
          return;
        } else if (outcome.status === 'invalid-url') {
          patchItem(item.id, { status: 'failed', error: strings.downloadInvalidToast });
          pump();
          return;
        } else if (outcome.status === 'no-permission') {
          patchItem(item.id, { status: 'failed', error: strings.downloadNoPermissionToast });
          pump();
          return;
        } else {
          patchItem(item.id, { status: 'failed', error: outcome.error.message });
          pump();
          return;
        }
      }
      const handle = startDownload(candidate, (ratio, speedBps) => {
        patchItem(item.id, { progress: ratio, speedBps: speedBps ?? null });
      });
      handles.set(item.id, handle);
      const outcome = await handle.result;
      handles.delete(item.id);
      if (outcome.status === 'ok') {
        patchItem(item.id, { status: 'done', progress: 1, speedBps: null });
      } else if (outcome.status === 'cancelled') {
        patchItem(item.id, { status: 'cancelled' });
      } else if (outcome.status === 'no-permission') {
        patchItem(item.id, { status: 'failed', error: strings.downloadNoPermissionToast });
      } else {
        patchItem(item.id, { status: 'failed', error: outcome.error.message });
      }
    } catch (error) {
      handles.delete(item.id);
      patchItem(item.id, {
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
      });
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
