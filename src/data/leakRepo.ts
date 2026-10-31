import type { SQLiteDatabase } from 'expo-sqlite';
import { getSetting, setSetting } from './settingsRepo';
import type { LeakEntry } from '../domain/leakScan';

/**
 * v3.2 — persistence for the gallery-leak registry (settings-table JSON).
 * Written by every successful media sync (replace semantics: the fresh scan
 * IS the truth), read by the folders banner, videoDelete and boot hydration.
 */

const KEY = 'gallery_leak_entries';

export async function getGalleryLeaks(db: SQLiteDatabase): Promise<LeakEntry[]> {
  const raw = await getSetting(db, KEY);
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const out: LeakEntry[] = [];
    for (const e of parsed) {
      if (
        e &&
        typeof e === 'object' &&
        typeof e.videoId === 'string' &&
        typeof e.assetId === 'string' &&
        (e.by === 'id' || e.by === 'fingerprint')
      ) {
        out.push({ videoId: e.videoId, assetId: e.assetId, by: e.by });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export async function setGalleryLeaks(
  db: SQLiteDatabase,
  leaks: readonly LeakEntry[],
): Promise<void> {
  await setSetting(db, KEY, JSON.stringify(leaks));
}

/** Removes every entry whose assetId or videoId is in the given sets. */
export async function removeGalleryLeaks(
  db: SQLiteDatabase,
  remove: { assetIds?: readonly string[]; videoIds?: readonly string[] },
): Promise<LeakEntry[]> {
  const current = await getGalleryLeaks(db);
  const assetIds = new Set(remove.assetIds ?? []);
  const videoIds = new Set(remove.videoIds ?? []);
  const kept = current.filter((l) => !assetIds.has(l.assetId) && !videoIds.has(l.videoId));
  if (kept.length !== current.length) {
    await setGalleryLeaks(db, kept);
  }
  return kept;
}
