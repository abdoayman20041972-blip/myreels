import { create } from 'zustand';
import { Linking } from 'react-native';
import * as MediaLibrary from 'expo-media-library/legacy';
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

/** 8.2.0 — what happened when he asked to deal with ONE exposed original.
 *  'opened' means the gallery app took the asset (he deletes it there);
 *  'deleted' means the intent was not deliverable and the app's own verified
 *  delete ran instead; 'gone' means MediaStore no longer has it. */
export type LeakOpenOutcome =
  | 'opened'
  | 'deleted'
  | 'denied'
  | 'no-permission'
  | 'gone'
  | 'error';

/** The MediaStore address of a video asset — the URI a gallery app expects. */
export function galleryAssetUri(assetId: string): string {
  return `content://media/external/video/media/${assetId}`;
}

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
  /** 8.2.0 — deal with ONE exposed original: hand it to the gallery app so he
   *  deletes it himself, with the verified in-app delete as the fallback. */
  openOriginal: (entry: LeakEntry) => Promise<LeakOpenOutcome>;
};

export const useLeakStore = create<LeakState>()((set, get) => {
  /** Drops one asset from the registry (memory + settings row). */
  const forget = async (assetId: string): Promise<void> => {
    const kept = get().leaks.filter((l) => l.assetId !== assetId);
    if (kept.length === get().leaks.length) {
      return;
    }
    set({ leaks: kept });
    const db = await openDatabase();
    await setGalleryLeaks(db, kept);
  };

  return {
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

  openOriginal: async (entry) => {
    // 1. Is the original still there at all? A deleted/trashed asset is not a
    //    leak — drop the stale entry instead of opening a dead URI. An
    //    unreadable probe is NOT proof of absence, so it falls through.
    try {
      const info = await MediaLibrary.getAssetInfoAsync(entry.assetId, {
        shouldDownloadFromNetwork: false,
      });
      if (!info) {
        await forget(entry.assetId);
        return 'gone';
      }
    } catch {
      // keep going: the gallery app is the better judge
    }

    // 2. Hand it to the gallery app. He deletes it there himself, in the app
    //    that owns the file — no second dialog from us, no retry from us.
    try {
      const uri = galleryAssetUri(entry.assetId);
      if (await Linking.canOpenURL(uri)) {
        await Linking.openURL(uri);
        return 'opened';
      }
    } catch (error) {
      const err = toError(error);
      appendErrorLog({
        message: `[leakStore] gallery intent failed: ${err.message}`,
        at: Date.now(),
      });
    }

    // 3. No app would take that asset: fall back to the app's OWN verified
    //    delete (one system dialog, MediaStore-confirmed). A denial keeps the
    //    entry — the warning stays true — and is never retried automatically.
    if (!(await hasVideoPermission())) {
      return 'no-permission';
    }
    try {
      await deleteFromGallery([entry.assetId]);
    } catch (error) {
      const err = toError(error);
      appendErrorLog({
        message: `[leakStore] original delete denied/failed: ${err.message}`,
        at: Date.now(),
      });
      return 'denied';
    }
    await forget(entry.assetId);
    return 'deleted';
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
  };
});
