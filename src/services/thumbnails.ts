import { Directory, File, Paths } from 'expo-file-system';
import { ENCRYPTED_VIDEO_SUFFIX } from '../domain/videoCrypto';
import * as VideoThumbnails from 'expo-video-thumbnails';

/**
 * Lazy thumbnail generation with disk cache, max 2 concurrent jobs (plan 6.4).
 *
 * v3.0: the in-memory uri cache is capped (LRU-ish) — with thousands of
 * videos an unbounded Map would grow forever on big library scrolls even
 * though the cells themselves are virtualized away.
 */

const MEMORY_CACHE = new Map<string, string>();
const MEMORY_CACHE_MAX = 300;
const INFLIGHT = new Map<string, Promise<string>>();
const QUEUE: (() => void)[] = [];
let activeJobs = 0;
const MAX_CONCURRENCY = 2;

/** Insert-order eviction: re-inserting a hit refreshes its recency. */
function cachePut(key: string, value: string): void {
  MEMORY_CACHE.delete(key);
  MEMORY_CACHE.set(key, value);
  if (MEMORY_CACHE.size > MEMORY_CACHE_MAX) {
    const oldest = MEMORY_CACHE.keys().next().value;
    if (oldest !== undefined) {
      MEMORY_CACHE.delete(oldest);
    }
  }
}

function cacheGet(key: string): string | undefined {
  const hit = MEMORY_CACHE.get(key);
  if (hit !== undefined) {
    // Refresh recency so recently shown cells survive eviction.
    MEMORY_CACHE.delete(key);
    MEMORY_CACHE.set(key, hit);
  }
  return hit;
}

function thumbsDir(): Directory {
  const dir = new Directory(Paths.cache, 'myreels-thumbs');
  if (!dir.exists) {
    dir.create({ idempotent: true });
  }
  return dir;
}

function thumbsDirIfExists(): Directory | null {
  const dir = new Directory(Paths.cache, 'myreels-thumbs');
  return dir.exists ? dir : null;
}

/** Removes a cached thumbnail (memory + disk). Returns true when there was
 *  something to remove. Used when a video becomes encrypted — no plaintext
 *  frame of it may stay in the cache — and by the boot purge for rows that
 *  were encrypted before that rule existed. */
export function dropThumbnail(videoId: string): boolean {
  const hadMemory = MEMORY_CACHE.delete(videoId);
  let hadDisk = false;
  try {
    const dir = thumbsDirIfExists();
    if (dir) {
      const f = new File(dir, `${videoId}.jpg`);
      if (f.exists) {
        f.delete();
        hadDisk = true;
      }
    }
  } catch {
    // best effort
  }
  return hadMemory || hadDisk;
}

function scheduleNext(): void {
  if (activeJobs >= MAX_CONCURRENCY) {
    return;
  }
  const job = QUEUE.shift();
  if (!job) {
    return;
  }
  activeJobs += 1;
  job();
}

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      task()
        .then(resolve, reject)
        .finally(() => {
          activeJobs -= 1;
          scheduleNext();
        });
    };
    QUEUE.push(run);
    scheduleNext();
  });
}

/**
 * Returns a local thumbnail URI for the video, generating and caching it on
 * disk when needed. The cached frame is taken at 1 second (plan 6.4).
 */
export async function getThumbnail(videoId: string, videoUri: string): Promise<string> {
  const cached = cacheGet(videoId);
  if (cached) {
    return cached;
  }
  const inflight = INFLIGHT.get(videoId);
  if (inflight) {
    return inflight;
  }

  const promise = enqueue(async () => {
    const dir = thumbsDir();
    const target = new File(dir, `${videoId}.jpg`);
    if (target.exists) {
      // Encrypted videos land here too: the grid thumbnail was generated
      // just BEFORE encryption (encryptVideoRow) and is served from cache.
      cachePut(videoId, target.uri);
      return target.uri;
    }
    if (videoUri.endsWith(ENCRYPTED_VIDEO_SUFFIX)) {
      // Never run the thumbnailer on ciphertext: it cannot produce a frame
      // (it always throws), and no plaintext frame of an encrypted video
      // may be written here. A cache wipe simply means no thumbnail.
      throw new Error('no thumbnail for an encrypted video (cache miss)');
    }
    try {
      const result = await VideoThumbnails.getThumbnailAsync(videoUri, {
        time: 1000,
        quality: 0.7,
      });
      try {
        const tmp = new File(result.uri);
        await tmp.move(target);
        cachePut(videoId, target.uri);
        return target.uri;
      } catch {
        // Move failed: use the original temp file.
        cachePut(videoId, result.uri);
        return result.uri;
      }
    } catch (error) {
      if (__DEV__) {
        console.error('[thumbnails] failed for', videoId, error);
      }
      throw error;
    } finally {
      INFLIGHT.delete(videoId);
    }
  });

  INFLIGHT.set(videoId, promise);
  return promise;
}
