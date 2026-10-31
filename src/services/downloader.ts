import * as LegacyFS from 'expo-file-system/legacy';
import { parseHls } from '../domain/hls';
import {
  ORIGINAL_LABEL,
  detectNoVideoReason,
  extractVideoCandidatesFromHtml,
  filenameFromUrl,
  isHlsUrl,
  parseHttpUrl,
  qualityLabel,
  uniqueFilenameFromName,
  videoExtensionOf,
  type NoVideoReason,
  type VideoCandidate,
} from '../domain/videoUrl';
import {
  cobaltRequestBody,
  isSocialVideoHost,
  isLoopbackServerUrl,
  mapCobaltResponse,
  normalizeCobaltServerUrl,
  type CobaltConfig,
  type CobaltMapped,
} from '../domain/cobalt';
import { downloadHlsToCache } from './hlsDownload';
import { UA, fetchWithTimeout } from './net';
import { moveIntoPrivate, probeDimensions, probeDurationMs, deletePrivateFile } from './privateStore';
import { useLibraryStore } from '../state/libraryStore';
import { appendErrorLog } from '../ui/errorLog';

/**
 * Download by link (v2.3). Three resolution layers, best first:
 * 1. Direct video files and unencrypted HLS playlists.
 * 2. Pages that publish their own video URLs (Open Graph / <video> / JSON-LD).
 * 3. The user's self-hosted cobalt server, when configured in settings —
 *    that is what unlocks TikTok, Instagram, X, YouTube, Facebook and the
 *    rest of the JavaScript-built platforms. Social links go to cobalt FIRST
 *    (local parsing is useless there); every other link only falls back to it
 *    when the page itself published nothing.
 *
 * v2.4: finished downloads move into the APP-PRIVATE storage and appear in
 * the in-app "التنزيلات" folder — they never touch the phone gallery, so no
 * media permission is needed to download.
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

/** Layers 1+2: everything the app can resolve on its own, no server needed. */
async function resolveLocally(parsed: URL): Promise<ResolveOutcome> {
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
}

/** Layer 3: ask the user's self-hosted cobalt server to resolve the link. */
async function resolveViaCobalt(link: string, cfg: CobaltConfig): Promise<CobaltMapped> {
  const base = normalizeCobaltServerUrl(cfg.serverUrl);
  if (!base) {
    return { status: 'error', reason: 'cobalt-invalid' };
  }
  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    if (cfg.apiKey?.trim()) {
      headers['Api-Key'] = cfg.apiKey.trim();
    }
    const res = await fetchWithTimeout(`${base}/`, 20_000, undefined, {
      method: 'POST',
      headers,
      body: JSON.stringify(cobaltRequestBody(link)),
    });
    const text = await res.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      // Not JSON at all: a dead proxy answers 5xx HTML, a wrong URL answers
      // 4xx HTML — both mean "this is not a working cobalt endpoint".
      return { status: 'error', reason: res.ok ? 'cobalt-invalid' : 'cobalt-unreachable' };
    }
    return mapCobaltResponse(json);
  } catch {
    // Nothing answered at all (refused / timeout). A loopback target means a
    // Termux server that is simply not running — say that instead of the
    // generic network phrasing.
    return {
      status: 'error',
      reason: isLoopbackServerUrl(base) ? 'cobalt-local-down' : 'cobalt-unreachable',
    };
  }
}

/**
 * v2.4 — a finished temp/cache file moves into the private downloads area,
 * gets its metadata probed (best effort), and is registered in the library
 * under the in-app "التنزيلات" folder.
 */
async function saveToPrivateDownloads(tempUri: string, preferredName: string): Promise<void> {
  const { uri, filename } = await moveIntoPrivate(tempUri, preferredName, 'downloads');
  try {
    const [dims, durationMs] = await Promise.all([
      probeDimensions(uri),
      probeDurationMs(uri),
    ]);
    await useLibraryStore.getState().addDownloadedVideo({
      uri,
      filename,
      durationMs,
      width: dims.width,
      height: dims.height,
    });
  } catch (error) {
    // Registration failed — never leave an orphan file in the sandbox.
    deletePrivateFile(uri);
    throw error;
  }
}

export async function resolveVideoOptions(input: string, cobalt?: CobaltConfig): Promise<ResolveOutcome> {
  const parsed = parseHttpUrl(input);
  if (!parsed) {
    return { status: 'invalid-url' };
  }
  try {
    const link = parsed.toString();
    const cfg = cobalt && cobalt.serverUrl.trim() ? cobalt : null;

    // Social platforms build their players with JavaScript — the cobalt server
    // is the only layer that can see through them, so it goes first.
    if (cfg && isSocialVideoHost(parsed.hostname)) {
      const viaServer = await resolveViaCobalt(link, cfg);
      if (viaServer.status === 'ok') {
        return { status: 'ok', candidates: viaServer.candidates };
      }
      const local = await resolveLocally(parsed);
      if (local.status === 'ok') {
        return local;
      }
      // Both failed: the server's reason is the more specific one for socials.
      return local.status === 'no-video' ? { status: 'no-video', reason: viaServer.reason } : local;
    }

    const local = await resolveLocally(parsed);
    if (local.status !== 'no-video' || !cfg) {
      return local;
    }
    // The page published nothing downloadable — give the cobalt server a
    // chance before giving up, and let its specific reason replace a generic
    // "unknown" (e.g. private content, rate limit, bad API key).
    const viaServer = await resolveViaCobalt(link, cfg);
    if (viaServer.status === 'ok') {
      return { status: 'ok', candidates: viaServer.candidates };
    }
    if (local.reason === 'unknown' && viaServer.reason !== 'cobalt-no-video') {
      return { status: 'no-video', reason: viaServer.reason };
    }
    return local;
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
function startFileDownload(candidate: VideoCandidate, onProgress?: (ratio: number | null) => void): DownloadHandle {
  const url = candidate.url;
  let cancelled = false;
  let resumable: LegacyFS.DownloadResumable | null = null;

  const run = async (): Promise<DownloadOutcome> => {
    let tempUri: string | null = null;
    try {
      const dir = `${LegacyFS.cacheDirectory ?? ''}myreels-downloads/`;
      await LegacyFS.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
      // v2.3: the cobalt server knows the real name (tunnel URLs do not).
      const filename = candidate.filename
        ? uniqueFilenameFromName(candidate.filename)
        : filenameFromUrl(new URL(url));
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
      await saveToPrivateDownloads(result.uri, filename);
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
      await saveToPrivateDownloads(uri, res.filename);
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
    : startFileDownload(candidate, onProgress);
}
