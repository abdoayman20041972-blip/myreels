import { Directory, File, Paths } from 'expo-file-system';
import * as VideoThumbnails from 'expo-video-thumbnails';

/**
 * Lazy thumbnail generation with disk cache, max 2 concurrent jobs (plan 6.4).
 */

const MEMORY_CACHE = new Map<string, string>();
const INFLIGHT = new Map<string, Promise<string>>();
const QUEUE: (() => void)[] = [];
let activeJobs = 0;
const MAX_CONCURRENCY = 2;

function thumbsDir(): Directory {
  const dir = new Directory(Paths.cache, 'myreels-thumbs');
  if (!dir.exists) {
    dir.create({ idempotent: true });
  }
  return dir;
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
  const cached = MEMORY_CACHE.get(videoId);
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
      MEMORY_CACHE.set(videoId, target.uri);
      return target.uri;
    }
    try {
      const result = await VideoThumbnails.getThumbnailAsync(videoUri, {
        time: 1000,
        quality: 0.7,
      });
      try {
        const tmp = new File(result.uri);
        tmp.move(target);
        MEMORY_CACHE.set(videoId, target.uri);
        return target.uri;
      } catch {
        // Move failed: use the original temp file.
        MEMORY_CACHE.set(videoId, result.uri);
        return result.uri;
      }
    } catch (error) {
      if (__DEV__) {
        console.warn('[thumbnails] failed for', videoId, error);
      }
      throw error;
    } finally {
      INFLIGHT.delete(videoId);
    }
  });

  INFLIGHT.set(videoId, promise);
  return promise;
}
