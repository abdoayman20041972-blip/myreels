import * as MediaLibrary from 'expo-media-library/legacy';
import { openDatabase } from '../data/db';
import * as videosRepo from '../data/videosRepo';
import { SETTINGS_KEYS, getSetting, setSetting } from '../data/settingsRepo';
import { libraryStore } from '../state/libraryStore';
import { useSettingsStore } from '../state/settingsStore';
import { hasVideoPermission } from './permissions';
import { appendErrorLog } from '../ui/errorLog';

/**
 * v2.2 — deleting video FILES from the device.
 *
 * Deletion policy: the FILE leaves the gallery; the library ROW survives as
 * is_missing = 1 (the same rule sync uses for vanished files), so likes,
 * comments and watch state are never lost by a deletion.
 *
 * Android 13+ routes deleteAssetsAsync through the system confirm dialog —
 * a denial throws, which maps to the 'denied' outcome (nothing was deleted,
 * so nothing is marked missing).
 */

export type DeleteOutcome = 'ok' | 'denied' | 'error';

/** Deletes the files of the given video ids from the device gallery. */
export async function deleteVideosFromDevice(videoIds: string[]): Promise<DeleteOutcome> {
  if (videoIds.length === 0) {
    return 'ok';
  }
  if (!(await hasVideoPermission())) {
    return 'denied';
  }
  try {
    await MediaLibrary.deleteAssetsAsync(videoIds);
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    appendErrorLog({
      message: `[videoDelete] deleteAssetsAsync: ${err.message}`,
      stack: err.stack,
      at: Date.now(),
    });
    // The system dialog was cancelled/denied — the files are still there.
    return 'denied';
  }
  const db = await openDatabase();
  for (const id of videoIds) {
    await videosRepo.markMissing(db, id);
  }
  libraryStore.getState().markVideosMissing(videoIds);
  return 'ok';
}

/** Local-calendar day key, e.g. "2026-1-30" — "daily" means a NEW day key. */
export function dayKey(ts: number = Date.now()): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export type DailyCleanupResult = {
  ran: boolean;
  deleted: number;
  outcome: DeleteOutcome | 'off' | 'already-done' | 'no-videos';
};

/**
 * Daily auto-delete: on the FIRST app open of each day, delete every
 * fully-watched (is_seen = 1) file from the device. Off by default and
 * gated by the explicit settings toggle; the timestamp is recorded before
 * the deletion so a denied system dialog cannot turn into a retry loop.
 */
export async function runDailyCleanupIfNeeded(): Promise<DailyCleanupResult> {
  const settings = useSettingsStore.getState();
  if (!settings.hydrated || !settings.dailyDeleteEnabled) {
    return { ran: false, deleted: 0, outcome: 'off' };
  }
  if (!(await hasVideoPermission())) {
    return { ran: false, deleted: 0, outcome: 'denied' };
  }
  const db = await openDatabase();
  const today = dayKey();
  const last = await getSetting(db, SETTINGS_KEYS.lastDailyDeleteAt);
  if (last === today) {
    return { ran: false, deleted: 0, outcome: 'already-done' };
  }
  await setSetting(db, SETTINGS_KEYS.lastDailyDeleteAt, today);

  const seenIds: string[] = [];
  for (const v of libraryStore.getState().videos.values()) {
    if (v.is_missing === 0 && v.is_seen === 1) {
      seenIds.push(v.id);
    }
  }
  if (seenIds.length === 0) {
    return { ran: true, deleted: 0, outcome: 'no-videos' };
  }
  const outcome = await deleteVideosFromDevice(seenIds);
  return { ran: true, deleted: outcome === 'ok' ? seenIds.length : 0, outcome };
}
