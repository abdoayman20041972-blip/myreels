import { Directory, File, Paths } from 'expo-file-system';
import { parseHls } from '../domain/hls';
import { fetchTextWithTimeout, fetchWithTimeout } from './net';

/**
 * Downloads an unencrypted VOD HLS media playlist by fetching its segments and
 * concatenating them into ONE file (.ts for MPEG-TS, .mp4 for fMP4 with init
 * segment). No transcoding. Encrypted / live / byte-range playlists are refused.
 */

type HlsFileResult =
  | { status: 'ok'; uri: string; filename: string }
  | { status: 'cancelled' }
  | { status: 'failed'; error: Error };

const CONCURRENCY = 4;
const SEGMENT_TIMEOUT_MS = 30_000;
const MAX_SEGMENTS = 5000;

async function fetchSegment(url: string, signal: AbortSignal): Promise<Uint8Array> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2 && !signal.aborted; attempt += 1) {
    try {
      const res = await fetchWithTimeout(url, SEGMENT_TIMEOUT_MS, signal);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} while fetching a segment`);
      }
      return new Uint8Array(await res.arrayBuffer());
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(signal.aborted ? 'aborted' : String(lastError));
}

export function downloadHlsToCache(
  mediaUrl: string,
  onProgress?: (ratio: number | null) => void,
): { result: Promise<HlsFileResult>; cancel: () => void } {
  let cancelled = false;
  const controller = new AbortController(); // shared by every request of this download

  const run = async (): Promise<HlsFileResult> => {
    let out: File | null = null;
    // NOTE: the real FileHandle.writeBytes returns a Promise and the expo docs
    // require awaiting it to keep writes in order, so every call is awaited.
    let handle: { writeBytes: (bytes: Uint8Array) => Promise<void>; close: () => void } | null = null;
    let succeeded = false;
    try {
      // v5.7 — full-body timeout: a playlist that answers and then stalls
      // used to hang this read forever.
      const res = await fetchTextWithTimeout(mediaUrl, 15_000, controller.signal);
      const playlist = parseHls(res.text, res.url || mediaUrl);
      if (!playlist || playlist.kind !== 'media') {
        throw new Error('not a media playlist');
      }
      if (playlist.encrypted || playlist.live || playlist.byteRange || playlist.multipleInit) {
        throw new Error('unsupported HLS playlist (encrypted, live, byte-range or multiple init segments)');
      }
      if (playlist.segments.length > MAX_SEGMENTS) {
        throw new Error('HLS playlist has too many segments');
      }

      const dir = new Directory(Paths.cache, 'myreels-downloads');
      if (!dir.exists) {
        dir.create({ idempotent: true });
      }
      const filename = `video-${Date.now()}.${playlist.container === 'fmp4' ? 'mp4' : 'ts'}`;
      out = new File(dir, filename);
      if (out.exists) {
        out.delete();
      }
      out.create();
      handle = out.open();

      const urls = playlist.initSegment ? [playlist.initSegment, ...playlist.segments] : playlist.segments;
      let done = 0;
      for (let i = 0; i < urls.length; i += CONCURRENCY) {
        if (cancelled) {
          return { status: 'cancelled' };
        }
        const window = urls.slice(i, i + CONCURRENCY);
        const chunks = await Promise.all(window.map((u) => fetchSegment(u, controller.signal)));
        if (cancelled) {
          return { status: 'cancelled' };
        }
        for (const chunk of chunks) {
          await handle.writeBytes(chunk); // in order: the window is awaited as a whole
        }
        done += window.length;
        onProgress?.(done / urls.length);
      }
      handle.close();
      handle = null;
      succeeded = true;
      return { status: 'ok', uri: out.uri, filename };
    } catch (error) {
      if (cancelled) {
        return { status: 'cancelled' };
      }
      return { status: 'failed', error: error instanceof Error ? error : new Error(String(error)) };
    } finally {
      try {
        handle?.close();
      } catch {
        /* ignore */
      }
      if (!succeeded && out) {
        try {
          out.delete();
        } catch {
          /* best effort */
        }
      }
    }
  };

  return {
    result: run(),
    cancel: () => {
      cancelled = true;
      controller.abort(); // in-flight segment requests stop immediately
    },
  };
}
