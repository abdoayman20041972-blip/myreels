import { create } from 'zustand';
import { toError } from '../domain/toError';
import { openDatabase } from '../data/db';
import { getGalleryLeaks, removeGalleryLeaks, setGalleryLeaks } from '../data/leakRepo';
import type { LeakEntry } from '../domain/leakScan';
import { deleteFromGallery } from '../services/privateStore';
import { hasVideoPermission } from '../services/permissions';
import { appendErrorLog } from '../ui/errorLog';

/**
 * v3.2 — in-memory mirror of the gallery-leak registry (data/leakRepo).
 *
 * Written by every successful media sync; the Folders tab renders a warning
 * banner while leaks exist, with a one-tap fix that deletes the surviving
 * gallery originals through the VERIFIED deleteFromGallery (one system
 * dialog for the whole batch).
 */

type LeakFixOutcome =
  | { status: 'ok'; fixed: number }
  | { status: 'denied' }
  | { status: 'no-permission' }
  | { status: 'error' };

type LeakState = {
  hydrated: boolean;
  leaks: LeakEntry[];
  fixing: boolean;
  hydrate: () => Promise<void>;
  /** Replace-semantics update (called by mediaSync after each scan). */
  setLeaks: (leaks: LeakEntry[]) => Promise<void>;
  /** 8.2.0 — ADD entries the move itself just produced (app-only survivors).
   *  Merged by assetId and persisted; the next sync replaces the whole list. */
  addLeaks: (leaks: readonly LeakEntry[]) => Promise<void>;
  /** The one-tap fix: delete the leaked originals from the phone gallery. */
  fixLeaks: () => Promise<LeakFixOutcome>;
};

export const useLeakStore = create<LeakState>()((set, get) => ({
  hydrated: false,
  leaks: [],
  fixing: false,

  hydrate: async () => {
    if (get().hydrated) {
      return;
    }
    const db = await openDatabase();
    const leaks = await getGalleryLeaks(db);
    set({ hydrated: true, leaks });
  },

  setLeaks: async (leaks) => {
    set({ leaks });
    const db = await openDatabase();
    await setGalleryLeaks(db, leaks);
  },

  addLeaks: async (leaks) => {
    if (leaks.length === 0) {
      return;
    }
    // Merge, deduped by assetId (the same surviving original can be reported
    // twice — by id now, by fingerprint on the next sync). The newer entry
    // wins for the same asset: it is the same file, re-described.
    const byAsset = new Map<string, LeakEntry>();
    for (const entry of get().leaks) {
      byAsset.set(entry.assetId, entry);
    }
    for (const entry of leaks) {
      byAsset.set(entry.assetId, entry);
    }
    const merged = Array.from(byAsset.values());
    set({ leaks: merged });
    const db = await openDatabase();
    await setGalleryLeaks(db, merged);
  },

  fixLeaks: async () => {
    const leaks = get().leaks;
    if (leaks.length === 0 || get().fixing) {
      return { status: 'ok', fixed: 0 };
    }
    if (!(await hasVideoPermission())) {
      return { status: 'no-permission' };
    }
    set({ fixing: true });
    try {
      try {
        // ONE call = ONE system dialog for the whole batch; the call now
        // verifies the deletion actually happened before resolving.
        await deleteFromGallery(leaks.map((l) => l.assetId));
      } catch (error) {
        const err = toError(error);
        appendErrorLog({
          message: `[leakStore] fix denied/failed: ${err.message}`,
          at: Date.now(),
        });
        // A user denial is indistinguishable from a failed batch here —
        // either way the files are still there and the banner must stay.
        return { status: 'denied' };
      }
      const db = await openDatabase();
      const kept = await removeGalleryLeaks(db, { assetIds: leaks.map((l) => l.assetId) });
      set({ leaks: kept });
      return { status: 'ok', fixed: leaks.length };
    } finally {
      set({ fixing: false });
    }
  },
}));
