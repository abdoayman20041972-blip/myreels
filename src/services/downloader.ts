import * as LegacyFS from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';
import { parseHls } from '../domain/hls';
import {
  ORIGINAL_LABEL,
  detectNoVideoReason,
  extractVideoCandidatesFromHtml,
  filenameFromUrl,
  isHlsUrl,
  parseHttpUrl,
  qualityLabel,
  videoExtensionOf,
  type NoVideoReason,
  type VideoCandidate,
} from '../domain/videoUrl';
import { downloadHlsToCache } from './hlsDownload';
import { UA, fetchWithTimeout } from './net';
import { syncLibrary } from './mediaSync';
import { appendErrorLog } from '../ui/errorLog';

/**
 * Download by link. Works only with direct video files and with pages that
 * publish their own video URLs in their HTML. It does not bypass protections.
 */

export type ResolveOutcome =
  | { status: 'ok'; candidates: VideoCandidate[] }
  | { status: 'invalid-url' }
  | { status: 'no-video'; reason: NoVideoReason }
  | { status: 'no-permission' }
  | { status: 'failed'; error: Error };

export type DownloadOutcome =
  | { status: 'ok'; filename: string }
  | { status: 'cancelled' }
  | { status: 'no-permission' }
  | { status: 'failed'; error: Error };

export type DownloadHandle = {
  result: Promise<DownloadOutcome>;
  cancel: () => Promise<void>;
};

const MAX_HTML_BYTES = 5_000_000;
const MIN_VIDEO_BYTES = 1024;


function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function logFailure(error: Error): void {
  appendErrorLog({ message: `download failed: ${error.message}`, stack: error.stack, at: Date.now() });
}

function single(url: string): VideoCandidate[] {
  return [{ url, label: ORIGINAL_LABEL, height: null, kind: 'file' }];
}

type ExpandResult = { candidates: VideoCandidate[]; reason: NoVideoReason | null };

/** Replaces each HLS playlist candidate by its downloadable quality variants. */
async function expandHls(input: VideoCandidate[]): Promise<ExpandResult> {
  const out: VideoCandidate[] = [];
  let reason: NoVideoReason | null = null;
  for (const c of input) {
    if (c.kind !== 'hls') {
      out.push(c);
      continue;
    }
    try {
      const res = await fetchWithTimeout(c.url);
      const playlist = parseHls(await res.text(), res.url || c.url);
      if (!playlist) {
        reason ??= 'hls-unsupported';
      } else if (playlist.kind === 'master') {
        const usable = playlist.variants.filter((v) => !v.separateAudio);
        if (usable.length === 0) {
          reason ??= 'hls-separate-audio';
        }
        for (const v of usable) {
          out.push({ url: v.url, label: qualityLabel(v.height), height: v.height, kind: 'hls' });
        }
      } else if (playlist.encrypted) {
        reason ??= 'hls-encrypted';
      } else if (playlist.live) {
        reason ??= 'hls-live';
      } else if (playlist.byteRange || playlist.multipleInit) {
        reason ??= 'hls-unsupported';
      } else {
        out.push(c);
      }
    } catch {
      reason ??= 'hls-unsupported';
    }
  }
  return { candidates: out, reason };
}

async function finishResolve(found: VideoCandidate[], html: string | null): Promise<ResolveOutcome> {
  const { candidates, reason } = await expandHls(found);
  if (candidates.length > 0) {
    return { status: 'ok', candidates };
  }
  return { status: 'no-video', reason: reason ?? (html ? detectNoVideoReason(html) : 'unknown') };
}

export async function resolveVideoOptions(input: string): Promise<ResolveOutcome> {
  const parsed = parseHttpUrl(input);
  if (!parsed) {
    return { status: 'invalid-url' };
  }
  try {
    const perm = await MediaLibrary.requestPermissionsAsync(false, ['video']);
    if (!perm.granted) {
      return { status: 'no-permission' };
    }
    if (isHlsUrl(parsed)) {
      return await finishResolve([{ url: parsed.toString(), label: ORIGINAL_LABEL, height: null, kind: 'hls' }], null);
    }
    if (videoExtensionOf(parsed)) {
      return { status: 'ok', candidates: single(parsed.toString()) };
    }
    const res = await fetchWithTimeout(parsed.toString());
    const type = res.headers.get('content-type') ?? '';
    if (type.startsWith('video/')) {
      return { status: 'ok', candidates: single(parsed.toString()) };
    }
    if (!type.includes('text/html') && !type.includes('application/xhtml')) {
      return { status: 'no-video', reason: 'unknown' };
    }
    if (Number(res.headers.get('content-length') ?? 0) > MAX_HTML_BYTES) {
      return { status: 'no-video', reason: 'unknown' };
    }
    const html = await res.text();
    const found = extractVideoCandidatesFromHtml(html, res.url || parsed.toString());
    return await finishResolve(found, html);
  } catch (error) {
    const err = toError(error);
    logFailure(err);
    return { status: 'failed', error: err };
  }
}

/**
 * Starts a cancellable download with progress. `onProgress` gets a ratio in
 * [0, 1], or null when the server does not report the total size.
 */
function startFileDownload(url: string, onProgress?: (ratio: number | null) => void): DownloadHandle {
  let cancelled = false;
  let resumable: LegacyFS.DownloadResumable | null = null;

  const run = async (): Promise<DownloadOutcome> => {
    let tempUri: string | null = null;
    try {
      const perm = await MediaLibrary.getPermissionsAsync(false, ['video']);
      if (!perm.granted) {
        return { status: 'no-permission' };
      }
      const dir = `${LegacyFS.cacheDirectory ?? ''}myreels-downloads/`;
      await LegacyFS.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
      const filename = filenameFromUrl(new URL(url));
      tempUri = `${dir}${filename}`;
      resumable = LegacyFS.createDownloadResumable(
        url,
        tempUri,
        { headers: { 'User-Agent': UA } },
        (p) => {
          onProgress?.(p.totalBytesExpectedToWrite > 0 ? p.totalBytesWritten / p.totalBytesExpectedToWrite : null);
        },
      );
      const result = await resumable.downloadAsync();
      if (cancelled) {
        return { status: 'cancelled' };
      }
      if (!result || result.status < 200 || result.status >= 300) {
        throw new Error(`HTTP ${result?.status ?? 'unknown'}`);
      }
      // Guard against error pages saved under a .mp4 name.
      const info = await LegacyFS.getInfoAsync(result.uri);
      if (!info.exists || info.size < MIN_VIDEO_BYTES) {
        throw new Error('invalid downloaded file (too small to be a video)');
      }
      await MediaLibrary.createAssetAsync(result.uri);
      void syncLibrary();
      return { status: 'ok', filename };
    } catch (error) {
      if (cancelled) {
        return { status: 'cancelled' };
      }
      const err = toError(error);
      logFailure(err);
      return { status: 'failed', error: err };
    } finally {
      if (tempUri) {
        await LegacyFS.deleteAsync(tempUri, { idempotent: true }).catch(() => {});
      }
    }
  };

  return {
    result: run(),
    cancel: async () => {
      cancelled = true;
      try {
        await resumable?.cancelAsync();
      } catch {
        /* already finished or cancelled */
      }
    },
  };
}

function startHlsDownload(mediaUrl: string, onProgress?: (ratio: number | null) => void): DownloadHandle {
  const job = downloadHlsToCache(mediaUrl, onProgress);
  const run = async (): Promise<DownloadOutcome> => {
    let uri: string | null = null;
    try {
      const perm = await MediaLibrary.getPermissionsAsync(false, ['video']);
      if (!perm.granted) {
        job.cancel();
        return { status: 'no-permission' };
      }
      const res = await job.result;
      if (res.status === 'cancelled') {
        return { status: 'cancelled' };
      }
      if (res.status === 'failed') {
        logFailure(res.error);
        return { status: 'failed', error: res.error };
      }
      uri = res.uri;
      const info = await LegacyFS.getInfoAsync(uri);
      if (!info.exists || info.size < MIN_VIDEO_BYTES) {
        throw new Error('invalid downloaded file (too small to be a video)');
      }
      await MediaLibrary.createAssetAsync(uri);
      void syncLibrary();
      return { status: 'ok', filename: res.filename };
    } catch (error) {
      const err = toError(error);
      logFailure(err);
      return { status: 'failed', error: err };
    } finally {
      if (uri) {
        await LegacyFS.deleteAsync(uri, { idempotent: true }).catch(() => {});
      }
    }
  };
  return { result: run(), cancel: async () => job.cancel() };
}

/** Entry point used by the UI: dispatches on the candidate kind. */
export function startDownload(candidate: VideoCandidate, onProgress?: (ratio: number | null) => void): DownloadHandle {
  return candidate.kind === 'hls'
    ? startHlsDownload(candidate.url, onProgress)
    : startFileDownload(candidate.url, onProgress);
}
