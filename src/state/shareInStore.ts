import { create } from 'zustand';
import { extractUrls } from '../domain/downloadQueue';
import { useDownloadQueueStore } from './downloadQueueStore';
import { useLockStore } from './lockStore';
import { useSettingsStore } from './settingsStore';

/**
 * Share-in flow (v5.1.1): another app shares a link to MyReels → the native
 * layer rewrites the Android ACTION_SEND into a myreels://share-in?text=…
 * deep link (plugins/share-intent.js) → the root layout hands it here and
 * navigates to the FULL-SCREEN share page (src/app/share-in.tsx).
 *
 * The page shows the link(s) with one big download button; the optional
 * «التنزيل التلقائي عند المشاركة» setting starts the download without the
 * press. Shares that arrive while the app is locked are stashed and
 * replayed the moment the user unlocks. While the user is back in the
 * sharing app (Instagram…), download failures/successes raise local
 * notifications (services/downloadNotifications.ts).
 */

const SHARE_IN_HOST = 'share-in';

type ShareInState = {
  visible: boolean;
  urls: string[];
  /** Queue item ids bound to the current overlay session. */
  boundIds: string[];
  /** Shares that arrived while the app was locked — replayed on unlock. */
  pending: string[];
  /** Parses a myreels://share-in URL and opens the overlay (or stashes it). */
  handleIncomingUrl: (url: string) => void;
  /** Enqueues the overlay's links and binds their queue items. */
  start: () => void;
  close: () => void;
  /** Called by the overlay when the lock releases: replay pending shares. */
  releasePending: () => void;
};

function shareInUrls(url: string): string[] {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'myreels:' || parsed.hostname !== SHARE_IN_HOST) {
      return []; // a normal in-app route, not a share
    }
    return extractUrls(parsed.searchParams.get('text') ?? '');
  } catch {
    return [];
  }
}

export const useShareInStore = create<ShareInState>()((set, get) => ({
  visible: false,
  urls: [],
  boundIds: [],
  pending: [],

  handleIncomingUrl: (url) => {
    const urls = shareInUrls(url);
    if (urls.length === 0) {
      return;
    }
    if (useLockStore.getState().locked) {
      const pending = [...get().pending, ...urls.filter((u) => !get().pending.includes(u))];
      set({ pending });
      return;
    }
    set({ visible: true, urls, boundIds: [] });
    if (useSettingsStore.getState().autoDownloadOnShare) {
      get().start();
    }
  },

  start: () => {
    const { urls, boundIds } = get();
    if (urls.length === 0 || boundIds.length > 0) {
      return; // nothing to start, or already started
    }
    const result = useDownloadQueueStore
      .getState()
      .enqueue(urls.map((u) => ({ input: u, source: 'share' as const })));
    // The freshly added items sit at the tail of the queue — bind them so
    // the overlay can mirror their progress.
    const items = useDownloadQueueStore.getState().items;
    const fresh = items.slice(items.length - result.added).map((i) => i.id);
    set({ boundIds: [...boundIds, ...fresh] });
  },

  close: () => set({ visible: false, urls: [], boundIds: [] }),

  releasePending: () => {
    const { pending, visible } = get();
    if (pending.length === 0 || visible) {
      return;
    }
    set({ pending: [], visible: true, urls: pending, boundIds: [] });
    if (useSettingsStore.getState().autoDownloadOnShare) {
      get().start();
    }
  },
}));
