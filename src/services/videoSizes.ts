import { File } from 'expo-file-system';
import { openDatabase } from '@/data/db';
import * as videosRepo from '@/data/videosRepo';
import { useLibraryStore } from '@/state/libraryStore';
import { appendErrorLog } from '@/ui/errorLog';

let running: Promise<void> | null = null;

/**
 * Measure the byte size of every video that has none yet (v8). Safe to call
 * often: one pass runs at a time, a failed file is skipped (never throws),
 * and results are stored in small batches so the UI updates as it goes.
 */
export function ensureVideoSizes(): Promise<void> {
  if (running) {
    return running;
  }
  running = (async () => {
    const pending = [...useLibraryStore.getState().videos.values()].filter(
      (v) => v.size_bytes == null && v.is_missing === 0,
    );
    if (pending.length === 0) {
      return;
    }
    const db = await openDatabase();
    let batch = new Map<string, number>();
    for (const v of pending) {
      try {
        const bytes = new File(v.uri).size;
        if (typeof bytes === 'number' && bytes >= 0) {
          await videosRepo.setVideoSize(db, v.id, bytes);
          batch.set(v.id, bytes);
        }
      } catch {
        // unreadable (permission/scoped storage): leave null, keep going
      }
      if (batch.size >= 25) {
        useLibraryStore.getState().applyVideoSizes(batch);
        batch = new Map();
      }
    }
    useLibraryStore.getState().applyVideoSizes(batch);
  })()
    .catch((error: unknown) => {
      appendErrorLog({
        message: `[videoSizes] ${error instanceof Error ? error.message : String(error)}`,
      });
    })
    .finally(() => {
      running = null;
    });
  return running;
}
