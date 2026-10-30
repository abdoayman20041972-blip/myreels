/**
 * Pure helpers for the self-hosted cobalt server integration (v2.3):
 * server-URL normalization, social-platform detection, request building and
 * response mapping. No network access here, so it is all unit-testable.
 */

import { ORIGINAL_LABEL, type VideoCandidate } from './videoUrl';

/** What the user configured in settings; an empty serverUrl disables it all. */
export type CobaltConfig = {
  serverUrl: string;
  apiKey?: string;
};

/**
 * Why the cobalt path failed. These join NoVideoReason (domain/videoUrl.ts)
 * so the settings screen can phrase each case for the user.
 */
export type CobaltReason =
  | 'cobalt-unreachable' // network error / server down
  | 'cobalt-invalid' // answered, but it is not a usable cobalt API
  | 'cobalt-auth' // missing or wrong API key
  | 'cobalt-turnstile' // instance demands browser (Turnstile) verification
  | 'cobalt-unsupported' // platform or link not supported by the server
  | 'cobalt-private' // private / age-restricted / region-locked content
  | 'cobalt-busy' // rate limited
  | 'cobalt-local-down' // the on-phone (Termux) server is not running
  | 'cobalt-no-video'; // processed fine, nothing downloadable

export type CobaltMapped =
  | { status: 'ok'; candidates: VideoCandidate[] }
  | { status: 'error'; reason: CobaltReason };

/**
 * Hosts whose pages build their players with JavaScript: local HTML parsing is
 * useless there, so a configured cobalt server handles them first.
 */
const SOCIAL_HOSTS = [
  'tiktok.com',
  'instagram.com',
  'instagr.am',
  'twitter.com',
  'x.com',
  'facebook.com',
  'fb.watch',
  'fb.com',
  'youtube.com',
  'youtu.be',
  'pinterest.com',
  'pin.it',
  'reddit.com',
  'redd.it',
  'snapchat.com',
  'streamable.com',
  't.me',
  'vimeo.com',
  'dailymotion.com',
  'dai.ly',
  'soundcloud.com',
  'loom.com',
  'rutube.ru',
  'vk.com',
  'ok.ru',
  'bsky.app',
];

/** Exact host or any subdomain of it — look-alike domains must NOT match. */
export function isSocialVideoHost(host: string): boolean {
  const h = host.toLowerCase();
  return SOCIAL_HOSTS.some((s) => h === s || h.endsWith(`.${s}`));
}

/** True for loopback hosts — a cobalt server running on the phone (Termux). */
export function isLoopbackHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '::1' || /^127\./.test(h);
}

/**
 * True for RFC1918 LAN hosts (192.168.x.x / 10.x.x.x / 172.16–31.x.x) — a
 * cobalt server on the user's own network has no TLS either.
 */
function isLanHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  return /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
}

/**
 * Extracts the bare host from input that has no protocol yet. IPv6 forms in
 * brackets keep their colons; anything else loses the ":port" suffix.
 */
function hostWithoutPort(authority: string): string {
  const hostPort = authority.split('@').pop() ?? authority;
  if (hostPort.startsWith('[')) {
    const end = hostPort.indexOf(']');
    return end >= 0 ? hostPort.slice(1, end) : hostPort.slice(1);
  }
  return hostPort.split(':')[0] ?? '';
}

/**
 * Normalizes what the user typed. An explicit http:// or https:// is always
 * respected. Without a protocol: http:// for the phone itself (Termux) or a
 * LAN address, https:// for everything else. Trailing slashes are stripped.
 * Returns null when it cannot become an http(s) URL.
 */
export function normalizeCobaltServerUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }
  let withProto: string;
  if (/^https?:\/\//i.test(trimmed)) {
    withProto = trimmed; // the user chose a protocol — keep it as typed
  } else {
    const authority = trimmed.split(/[/?#]/)[0] ?? '';
    const host = hostWithoutPort(authority);
    const proto = isLoopbackHost(host) || isLanHost(host) ? 'http://' : 'https://';
    withProto = proto + trimmed;
  }
  let url: URL;
  try {
    url = new URL(withProto);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null;
  }
  let out = `${url.protocol}//${url.host}`;
  if (url.pathname && url.pathname !== '/') {
    out += url.pathname.replace(/\/+$/, '');
  }
  return out;
}

/** True when a NORMALIZED server URL points back at the phone itself. */
export function isLoopbackServerUrl(normalizedUrl: string): boolean {
  try {
    return isLoopbackHost(new URL(normalizedUrl).hostname);
  } catch {
    return false;
  }
}

/** POST body for the cobalt API root: best quality, clean file names. */
export function cobaltRequestBody(link: string): Record<string, unknown> {
  return {
    url: link,
    videoQuality: '1080',
    filenameStyle: 'basic',
    downloadMode: 'auto',
  };
}

function isHttpUrl(value: unknown): value is string {
  return typeof value === 'string' && /^https?:\/\//i.test(value);
}

function mapCobaltErrorCode(code: string): CobaltReason {
  if (code.includes('turnstile')) {
    return 'cobalt-turnstile';
  }
  if (code.includes('auth.key') || code.includes('auth.jwt') || code.includes('unauthorized')) {
    return 'cobalt-auth';
  }
  if (
    code.includes('service.unsupported') ||
    code.includes('service.disabled') ||
    code.includes('link.unsupported') ||
    code.includes('link.invalid') ||
    code.includes('too_long')
  ) {
    return 'cobalt-unsupported';
  }
  if (code.includes('rate')) {
    return 'cobalt-busy';
  }
  if (code.includes('content.video.age') || code.includes('content.video.region') || code.includes('private')) {
    return 'cobalt-private';
  }
  return 'cobalt-no-video';
}

/**
 * Maps a parsed cobalt JSON body to download candidates:
 * - tunnel / redirect → one direct file candidate (keeps the server's filename).
 * - picker → numbered candidates from its VIDEO entries only (carousels).
 * - error / anything else → a CobaltReason for the UI to phrase.
 */
export function mapCobaltResponse(json: unknown): CobaltMapped {
  if (typeof json !== 'object' || json === null) {
    return { status: 'error', reason: 'cobalt-invalid' };
  }
  const obj = json as Record<string, unknown>;
  const status = typeof obj.status === 'string' ? obj.status : '';

  if (status === 'tunnel' || status === 'redirect') {
    if (!isHttpUrl(obj.url)) {
      return { status: 'error', reason: 'cobalt-invalid' };
    }
    const filename =
      typeof obj.filename === 'string' && obj.filename.trim() ? obj.filename.trim() : undefined;
    return {
      status: 'ok',
      candidates: [{ url: obj.url, label: ORIGINAL_LABEL, height: null, kind: 'file', filename }],
    };
  }

  if (status === 'picker' && Array.isArray(obj.picker)) {
    const items = obj.picker.filter(
      (it): it is { type: string; url: string } =>
        typeof it === 'object' &&
        it !== null &&
        (it as Record<string, unknown>).type === 'video' &&
        isHttpUrl((it as Record<string, unknown>).url),
    );
    if (items.length === 0) {
      return { status: 'error', reason: 'cobalt-no-video' };
    }
    return {
      status: 'ok',
      candidates: items.map((it, i) => ({
        url: it.url,
        label: `فيديو ${i + 1}`,
        height: null,
        kind: 'file' as const,
      })),
    };
  }

  if (status === 'error') {
    const err = obj.error;
    const code =
      typeof err === 'object' && err !== null && typeof (err as Record<string, unknown>).code === 'string'
        ? ((err as Record<string, unknown>).code as string)
        : '';
    return { status: 'error', reason: mapCobaltErrorCode(code) };
  }

  return { status: 'error', reason: 'cobalt-invalid' };
}
