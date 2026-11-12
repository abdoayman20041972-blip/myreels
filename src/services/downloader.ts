import * as LegacyFS from 'expo-file-system/legacy';
import { Directory, File, Paths } from 'expo-file-system';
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
  type CobaltReason,
} from '../domain/cobalt';
import { isConnectivityReason, pickFailoverReason, aggregateServerAttempts, type CobaltServer, type ServerAttempt } from '../domain/cobaltServers';
import {
  partitionServersByHealth,
  recordHealthFailure,
  recordHealthSuccess,
} from '../domain/serverHealth';
import { loadServerHealth, saveServerHealth } from './serverHealthStore';
import { isPickerCarousel, pickBestCandidate } from '../domain/downloadQueue';
import { downloadHlsToCache } from './hlsDownload';
import { UA, fetchTextWithTimeout } from './net';
import { moveIntoPrivate, probeDimensions, probeDurationMs, deletePrivateFile } from './privateStore';
import { startParallelFileDownload } from './parallelDownload';
import { useLibraryStore } from '../state/libraryStore';
import { appendErrorLog } from '../ui/errorLog';

/**
 * Download by link. Resolution layers, best first:
 * 1. Direct video files and unencrypted HLS playlists.
 * 2. Pages that publish their own video URLs (Open Graph / <video> / JSON-LD).
 * 3. The user's cobalt servers (v3.0: an ordered LIST — cloud instance,
 *    on-phone Termux instance, backups…) tried one after another until one
 *    resolves the link. That is what unlocks TikTok, Instagram, X, YouTube
 *    and the rest of the JavaScript-built platforms. Social links go to the
 *    servers FIRST (local parsing is useless there); every other link only
 *    falls back to them when the page itself published nothing.
 *
 * v2.4: finished downloads move into the APP-PRIVATE storage and appear in
 * the in-app "التنزيلات" folder — they never touch the phone gallery, so no
 * media permission is needed to download.
 *
 * v3.0: direct file downloads run through the parallel multi-connection
 * engine first (Range requests) and fall back to a single connection when
 * the server can't do ranges. Progress optionally carries a live speed.
 *
 * v5.2: startLinkDownload wraps resolve+transfer with END-TO-END server
 * failover — when the server that resolved the link falls MID-TRANSFER,
 * the next server in the chain re-resolves and finishes the download.
 */

type ResolveOutcome =
  | { status: 'ok'; candidates: VideoCandidate[]; /** v5.2 — the cobalt server that produced the candidates, when any. */ viaServerUrl?: string; /** v5.3 — servers that never answered during THIS resolution — excluded from the later passes of the same download. */ viaDeadUrls?: string[] }
  | { status: 'invalid-url' }
  | { status: 'no-video'; reason: NoVideoReason }
  | { status: 'no-permission' }
  | { status: 'failed'; error: Error };

type DownloadOutcome =
  | { status: 'ok'; filename: string }
  | { status: 'cancelled' }
  | { status: 'no-permission' }
  | { status: 'failed'; error: Error };

export type DownloadHandle = {
  result: Promise<DownloadOutcome>;
  cancel: () => Promise<void>;
};

/**
 * Progress callback: ratio in [0, 1] (null when the server hides the total
 * size) plus the live speed in bytes/second when the parallel engine runs.
 */
type DownloadProgress = (ratio: number | null, speedBps?: number | null) => void;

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
async function expandHls(input: VideoCandidate[], signal?: AbortSignal): Promise<ExpandResult> {
  const out: VideoCandidate[] = [];
  let reason: NoVideoReason | null = null;
  for (const c of input) {
    if (c.kind !== 'hls') {
      out.push(c);
      continue;
    }
    try {
      // v5.7 — full-body timeout: a stalled playlist body used to hang here.
      const res = await fetchTextWithTimeout(c.url, 15_000, signal);
      const playlist = parseHls(res.text, res.url || c.url);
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

async function finishResolve(
  found: VideoCandidate[],
  html: string | null,
  signal?: AbortSignal,
): Promise<ResolveOutcome> {
  const { candidates, reason } = await expandHls(found, signal);
  if (candidates.length > 0) {
    return { status: 'ok', candidates };
  }
  return { status: 'no-video', reason: reason ?? (html ? detectNoVideoReason(html) : 'unknown') };
}

/** Layers 1+2: everything the app can resolve on its own, no server needed. */
async function resolveLocally(parsed: URL, signal?: AbortSignal): Promise<ResolveOutcome> {
  if (isHlsUrl(parsed)) {
    return await finishResolve([{ url: parsed.toString(), label: ORIGINAL_LABEL, height: null, kind: 'hls' }], null, signal);
  }
  if (videoExtensionOf(parsed)) {
    return { status: 'ok', candidates: single(parsed.toString()) };
  }
  // v5.7 — fetchTextWithTimeout: the abort timer stays armed through the
  // body read, so a server that answers headers and then stalls can no
  // longer wedge the resolution (and the queue slot behind it) forever.
  const res = await fetchTextWithTimeout(parsed.toString(), 15_000, signal);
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
  const html = res.text;
  const found = extractVideoCandidatesFromHtml(html, res.url || parsed.toString());
  return await finishResolve(found, html, signal);
}

/** Asks ONE cobalt server to resolve the link. `signal` (v5.5) lets the
 *  hedged chain abort the losers once a winner exists. */
async function resolveViaCobalt(link: string, cfg: CobaltConfig, signal?: AbortSignal): Promise<CobaltMapped> {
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
    const res = await fetchTextWithTimeout(`${base}/`, 20_000, signal, {
      method: 'POST',
      headers,
      body: JSON.stringify(cobaltRequestBody(link)),
    });
    const text = res.text;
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
 * v3.0 — walks the server list in order; the first server that resolves the
 * link wins. Every failure reason is kept so the caller can pick the most
 * meaningful one for the whole chain. v5.3: servers that never answered
 * (refused / timed out / Termux not running) are also reported as dead so
 * the end-to-end failover never re-probes them for the same download.
 *
 * v5.5 adds two things on top:
 * - HEDGED RESOLUTION: a server that stays silent for RESOLVE_HEDGE_DELAY_MS
 *   no longer blocks the chain — the next server launches in parallel and
 *   the first answer wins (fast failures still advance instantly, so the
 *   happy path stays strictly sequential and order-respecting).
 * - CIRCUIT BREAKER: connectivity failures are counted ACROSS downloads
 *   (domain/serverHealth, persisted via the settings table). A server that
 *   failed HEALTH_FAILURE_THRESHOLD times in a row is skipped for
 *   HEALTH_COOLDOWN_MS — and when EVERY server is on cooldown the chain
 *   still tries them all: a cooldown optimizes probing, it never blocks a
 *   download.
 */
type ServersOutcome =
  | { status: 'ok'; candidates: VideoCandidate[]; viaServerUrl: string; deadUrls: string[] }
  | { status: 'error'; reasons: CobaltReason[]; deadUrls: string[] };

/** The silence window after which the NEXT server is launched in parallel. */
const RESOLVE_HEDGE_DELAY_MS = 5_000;

type LaunchedResolution = {
  url: string;
  controller: AbortController;
  settled: Promise<ServerAttempt>;
};

/** Launches one server's resolution; it never rejects and flags aborts.
 *  v5.7 — `externalSignal` (the download's own cancel) aborts this attempt
 *  too, so cancelling DURING resolution actually stops the fetches. */
function launchResolution(
  link: string,
  server: CobaltServer,
  externalSignal?: AbortSignal,
): LaunchedResolution {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal?.aborted) {
    controller.abort();
  } else {
    externalSignal?.addEventListener('abort', onExternalAbort);
  }
  const settled = (async (): Promise<ServerAttempt> => {
    try {
      const mapped = await resolveViaCobalt(
        link,
        { serverUrl: server.url, apiKey: server.apiKey },
        controller.signal,
      );
      return { url: server.url, mapped, aborted: controller.signal.aborted };
    } catch {
      return { url: server.url, mapped: null, aborted: controller.signal.aborted };
    } finally {
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  })();
  return { url: server.url, controller, settled };
}

/** Resolves with the attempt when it settles, or null when the hedge window
 *  elapses first (the attempt keeps running in the background). */
function waitForHedgeWindow(p: Promise<ServerAttempt>): Promise<ServerAttempt | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), RESOLVE_HEDGE_DELAY_MS);
    p.then((value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
}

/** v5.7 — serializes health load→record→save across the two concurrent
 *  queue slots: two interleaved saves used to overwrite each other's
 *  failure counts, so the breaker needed 2× the failures to trip. */
let healthPersistQueue: Promise<void> = Promise.resolve();
function persistHealthUpdates(
  updates: readonly { url: string; kind: 'success' | 'failure' }[],
): Promise<void> {
  const run = async (): Promise<void> => {
    if (updates.length === 0) {
      return;
    }
    const now = Date.now();
    let health = await loadServerHealth();
    for (const u of updates) {
      health =
        u.kind === 'success'
          ? recordHealthSuccess(health, u.url)
          : recordHealthFailure(health, u.url, now);
    }
    await saveServerHealth(health, now);
  };
  healthPersistQueue = healthPersistQueue.then(run, run);
  return healthPersistQueue;
}

async function resolveViaServers(
  link: string,
  servers: readonly CobaltServer[],
  signal?: AbortSignal,
): Promise<ServersOutcome> {
  if (servers.length === 0) {
    return { status: 'error', reasons: [], deadUrls: [] };
  }
  const now = Date.now();
  const health = await loadServerHealth();
  const { live } = partitionServersByHealth(servers, health, now);
  const chain: readonly CobaltServer[] = live.length > 0 ? live : servers;

  const launched: LaunchedResolution[] = [];
  const earlyResults: ServerAttempt[] = [];
  let winner: LaunchedResolution | null = null;
  let winnerResult: ServerAttempt | null = null;

  for (const server of chain) {
    const attempt = launchResolution(link, server, signal);
    launched.push(attempt);
    const early = await waitForHedgeWindow(attempt.settled);
    if (early && !early.aborted && early.mapped?.status === 'ok') {
      winner = attempt;
      winnerResult = early;
      break;
    }
    if (early) {
      earlyResults.push(early); // a fast failure — advance immediately
    }
    // early === null: the server is still silent after the hedge window —
    // the loop launches the NEXT server in parallel while this one runs.
  }

  let finished: ServerAttempt[];
  if (winner && winnerResult) {
    // The losers are aborted: their in-flight fetches stop, and because an
    // aborted fetch is not evidence about a server, their outcomes are
    // ignored everywhere (reasons, deadUrls, health).
    for (const attempt of launched) {
      if (attempt !== winner) {
        attempt.controller.abort();
      }
    }
    finished = [...earlyResults, winnerResult];
  } else {
    // No winner yet: every launched attempt (including the hedged
    // stragglers) gets to settle; launch order breaks any tie.
    finished = await Promise.all(launched.map((a) => a.settled));
  }

  const aggregated = aggregateServerAttempts(finished);

  // Health updates: a success clears the entry; a connectivity failure
  // counts toward the cooldown. Aborted attempts and content-level errors
  // (auth / rate limit / …) say nothing about reachability. v5.7: persisted
  // through a mutex against the concurrent queue slot.
  const healthUpdates: { url: string; kind: 'success' | 'failure' }[] = [];
  for (const attempt of finished) {
    if (attempt.aborted || attempt.mapped === null) {
      continue;
    }
    if (attempt.mapped.status === 'ok') {
      healthUpdates.push({ url: attempt.url, kind: 'success' });
    } else if (isConnectivityReason(attempt.mapped.reason)) {
      healthUpdates.push({ url: attempt.url, kind: 'failure' });
    }
  }
  await persistHealthUpdates(healthUpdates);

  return aggregated.status === 'ok'
    ? { status: 'ok', candidates: aggregated.candidates, viaServerUrl: aggregated.viaServerUrl, deadUrls: aggregated.deadUrls }
    : { status: 'error', reasons: aggregated.reasons, deadUrls: aggregated.deadUrls };
}

/** True when both URLs share protocol+host+port — a tunnel served by the server itself. */
function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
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

export async function resolveVideoOptions(
  input: string,
  servers?: CobaltServer[],
  signal?: AbortSignal,
): Promise<ResolveOutcome> {
  const parsed = parseHttpUrl(input);
  if (!parsed) {
    return { status: 'invalid-url' };
  }
  try {
    const link = parsed.toString();
    const chain = servers && servers.length > 0 ? servers : null;

    // Social platforms build their players with JavaScript — the cobalt
    // servers are the only layer that can see through them, so they go first.
    if (chain && isSocialVideoHost(parsed.hostname)) {
      const viaServers = await resolveViaServers(link, chain, signal);
      if (viaServers.status === 'ok') {
        return { status: 'ok', candidates: viaServers.candidates, viaServerUrl: viaServers.viaServerUrl, viaDeadUrls: viaServers.deadUrls };
      }
      const local = await resolveLocally(parsed, signal);
      if (local.status === 'ok') {
        return local;
      }
      // Everything failed: the servers' combined reason is the most specific
      // one for socials.
      return local.status === 'no-video'
        ? { status: 'no-video', reason: pickFailoverReason(viaServers.reasons) }
        : local;
    }

    const local = await resolveLocally(parsed, signal);
    if (local.status !== 'no-video' || !chain) {
      return local;
    }
    // The page published nothing downloadable — give the servers a chance
    // before giving up, and let their specific reason replace a generic
    // "unknown" (e.g. private content, rate limit, bad API key).
    const viaServers = await resolveViaServers(link, chain, signal);
    if (viaServers.status === 'ok') {
      return { status: 'ok', candidates: viaServers.candidates, viaServerUrl: viaServers.viaServerUrl, viaDeadUrls: viaServers.deadUrls };
    }
    if (local.reason === 'unknown' && viaServers.reasons.length > 0) {
      const combined = pickFailoverReason(viaServers.reasons);
      if (combined !== 'cobalt-no-video') {
        return { status: 'no-video', reason: combined };
      }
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
 * [0, 1] (null when the server does not report the total size) and, while
 * the parallel engine runs, the live speed in bytes/second.
 *
 * Direct files go through the parallel multi-connection engine first; when
 * the server cannot serve byte ranges (or the parallel attempt fails), the
 * classic single connection takes over.
 */
function startFileDownload(candidate: VideoCandidate, onProgress?: DownloadProgress): DownloadHandle {
  const url = candidate.url;
  let cancelled = false;
  let activeCancel: (() => Promise<void>) | null = null;
  let tempUri: string | null = null;
  let filename = '';

  const finish = async (): Promise<DownloadOutcome> => {
    const info = await LegacyFS.getInfoAsync(tempUri as string);
    if (!info.exists || info.size < MIN_VIDEO_BYTES) {
      throw new Error('invalid downloaded file (too small to be a video)');
    }
    await saveToPrivateDownloads(tempUri as string, filename);
    return { status: 'ok', filename };
  };

  /** The v2.x single-connection path, kept as the fallback. */
  const singleConnection = async (): Promise<DownloadOutcome> => {
    const resumable = LegacyFS.createDownloadResumable(
      url,
      tempUri as string,
      { headers: { 'User-Agent': UA } },
      (p) => {
        onProgress?.(p.totalBytesExpectedToWrite > 0 ? p.totalBytesWritten / p.totalBytesExpectedToWrite : null);
      },
    );
    activeCancel = async () => {
      try {
        await resumable.cancelAsync();
      } catch {
        /* already finished or cancelled */
      }
    };
    const result = await resumable.downloadAsync();
    if (cancelled) {
      return { status: 'cancelled' };
    }
    if (!result || result.status < 200 || result.status >= 300) {
      throw new Error(`HTTP ${result?.status ?? 'unknown'}`);
    }
    return await finish();
  };

  const run = async (): Promise<DownloadOutcome> => {
    try {
      const dir = `${LegacyFS.cacheDirectory ?? ''}myreels-downloads/`;
      await LegacyFS.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
      // v2.3: the cobalt server knows the real name (tunnel URLs do not).
      filename = candidate.filename
        ? uniqueFilenameFromName(candidate.filename)
        : filenameFromUrl(new URL(url));
      tempUri = `${dir}${filename}`;

      // v3.0 — parallel multi-connection engine (Range requests).
      const parallel = startParallelFileDownload(url, tempUri, (ratio, speedBps) => {
        onProgress?.(ratio, speedBps);
      });
      activeCancel = parallel.cancel;
      const par = await parallel.result;
      if (par.status === 'ok') {
        if (cancelled) {
          return { status: 'cancelled' };
        }
        return await finish();
      }
      if (par.status === 'cancelled') {
        return { status: 'cancelled' };
      }
      if (par.status === 'failed') {
        logFailure(par.error); // diagnostics; the fallback may still succeed
      }
      return await singleConnection();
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
      await activeCancel?.();
    },
  };
}

/**
 * v5.7 — boot-time sweep of the downloads cache. A process kill mid-download
 * stranded partials forever: single-connection temp files, HLS `video-*.ts`
 * outputs and whole `par-<ts>/` chunk directories (up to the full file size
 * each) — nothing else ever cleaned them, so repeated kills grew the cache
 * without bound. Nothing legitimate lives in this directory longer than a
 * download, and the queue is memory-only, so at boot everything older than
 * the grace window is a crashed run's leftover.
 */
const STALE_DOWNLOAD_CACHE_MS = 10 * 60 * 1000;
export function sweepStaleDownloadCache(): void {
  try {
    const dir = new Directory(Paths.cache, 'myreels-downloads');
    if (!dir.exists) {
      return;
    }
    const now = Date.now();
    for (const item of dir.list()) {
      try {
        if (item instanceof File) {
          const mtime = item.modificationTime ?? item.creationTime ?? 0;
          if (now - mtime > STALE_DOWNLOAD_CACHE_MS) {
            item.delete();
          }
        } else if (item instanceof Directory) {
          // Chunk workdirs (`par-*`): Directory exposes no mtime, so probe
          // a child's. The sweep runs at BOOT only (the queue is
          // memory-only — nothing is in flight), and the grace window
          // keeps this conservative anyway.
          let mtime = 0;
          try {
            for (const child of item.list()) {
              if (child instanceof File) {
                mtime = child.modificationTime ?? child.creationTime ?? 0;
                break;
              }
            }
          } catch {
            /* unreadable — treat as stale */
          }
          if (now - mtime > STALE_DOWNLOAD_CACHE_MS) {
            item.delete();
          }
        }
      } catch {
        /* one stubborn entry must not abort the sweep */
      }
    }
  } catch {
    /* best effort */
  }
}

function startHlsDownload(mediaUrl: string, onProgress?: DownloadProgress): DownloadHandle {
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
export function startDownload(candidate: VideoCandidate, onProgress?: DownloadProgress): DownloadHandle {
  return candidate.kind === 'hls'
    ? startHlsDownload(candidate.url, onProgress)
    : startFileDownload(candidate, onProgress);
}

// ── v5.2 — end-to-end link download with server failover ────────────────

export type LinkDownloadOutcome =
  | { status: 'ok'; filename: string }
  | { status: 'cancelled' }
  | { status: 'invalid-url' }
  | { status: 'no-video'; reason: NoVideoReason }
  | { status: 'no-permission' }
  | { status: 'failed'; error: Error };

export type LinkDownloadHandle = {
  result: Promise<LinkDownloadOutcome>;
  cancel: () => Promise<void>;
};

export type LinkDownloadOptions = {
  onProgress?: DownloadProgress;
  /** Fired after every resolution pass — the caller splits carousels and
   *  adopts the resolved file name for its label from here. */
  onResolved?: (info: { candidates: VideoCandidate[]; viaServerUrl: string | null }) => void;
  /** Skips the first resolution pass: download this already-picked
   *  candidate (the settings link tab after the user chose a quality).
   *  If ITS transfer dies on the resolving server, failover still kicks in. */
  seedCandidate?: { candidate: VideoCandidate; viaServerUrl: string | null };
};

/**
 * v5.2 — downloads a RAW link with the full failover chain.
 *
 * v5.0 already walked the server LIST while RESOLVING (server 1
 * unreachable → server 2 answers). This closes the second half: when the
 * FILE TRANSFER itself dies on the server that resolved the link (its
 * tunnel fell mid-download), that server is excluded and the remaining
 * chain re-resolves and re-downloads — «الخادم الأول وقع؟ الثاني يُكمل».
 *
 * A transfer only counts as server-side when the failing URL is served by
 * the resolving server itself (tunnel URLs share its origin); a CDN link
 * (redirect / picker result) has nothing to do with the server, so it
 * fails without a pointless re-route.
 */
export function startLinkDownload(
  input: string,
  servers: readonly CobaltServer[],
  options?: LinkDownloadOptions,
): LinkDownloadHandle {
  let cancelled = false;
  let activeCancel: (() => Promise<void>) | null = null;
  // v5.7 — reaches INTO the resolution phase: cancelling while the link is
  // still being resolved now aborts the in-flight fetches instead of
  // waiting out their timeouts with a dead queue slot.
  const resolveAbort = new AbortController();

  const run = async (): Promise<LinkDownloadOutcome> => {
    const deadServers = new Set<string>();
    let seeded = options?.seedCandidate ?? null;
    // Each failed transfer excludes one server, so the loop is bounded by
    // the chain length (+1 for the seed pass).
    for (let pass = 0; pass <= servers.length; pass += 1) {
      if (cancelled) {
        return { status: 'cancelled' };
      }
      let candidates: VideoCandidate[];
      let viaServerUrl: string | null;
      if (seeded) {
        candidates = [seeded.candidate];
        viaServerUrl = seeded.viaServerUrl;
        seeded = null;
      } else {
        const resolved = await resolveVideoOptions(
          input,
          servers.filter((s) => !deadServers.has(s.url)),
          resolveAbort.signal,
        );
        if (resolved.status !== 'ok') {
          return resolved; // invalid-url / no-video / no-permission / failed
        }
        candidates = resolved.candidates;
        viaServerUrl = resolved.viaServerUrl ?? null;
        // v5.3 — servers that never answered during THIS pass are dead for
        // the rest of the download: a later pass must hand the link to the
        // next LIVE server, not re-probe a server that just went down.
        for (const deadUrl of resolved.viaDeadUrls ?? []) {
          deadServers.add(deadUrl);
        }
      }
      if (cancelled) {
        return { status: 'cancelled' };
      }
      options?.onResolved?.({ candidates, viaServerUrl });

      // A carousel downloads its first entry here; the caller splits the
      // rest through onResolved (those are direct CDN files — no chain).
      const candidate = isPickerCarousel(candidates) ? candidates[0] : pickBestCandidate(candidates);

      const handle = startDownload(candidate, options?.onProgress);
      activeCancel = handle.cancel;
      let outcome: DownloadOutcome;
      try {
        outcome = await handle.result;
      } finally {
        activeCancel = null;
      }
      if (outcome.status !== 'failed') {
        return outcome; // ok / cancelled / no-permission — as-is
      }
      // The transfer died. Fail over ONLY when it was proxied by the
      // server that resolved the link AND another server is still alive.
      if (
        viaServerUrl == null ||
        !sameOrigin(candidate.url, viaServerUrl) ||
        !servers.some((s) => s.url !== viaServerUrl && !deadServers.has(s.url))
      ) {
        logFailure(outcome.error);
        return { status: 'failed', error: outcome.error };
      }
      deadServers.add(viaServerUrl);
      // loop → the next live server re-resolves and finishes the download
    }
    return { status: 'failed', error: new Error('download failed on every server') };
  };

  return {
    result: run(),
    cancel: async () => {
      cancelled = true;
      resolveAbort.abort();
      await activeCancel?.();
    },
  };
}
