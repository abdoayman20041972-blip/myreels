/**
 * Pure helpers for "download by link": URL validation, direct-video detection
 * and extraction of the video URLs a page itself publishes (Open Graph /
 * <video> / <source> tags). No network access here, so it is unit-testable.
 */

import type { CobaltReason } from './cobalt';

export const ORIGINAL_LABEL = 'الأصلية';
const VIDEO_EXTENSIONS = ['mp4', 'm4v', 'mov', 'webm', 'mkv', '3gp'];
const UNSUPPORTED_EXTENSIONS = ['mpd'];
const HLS_MIME = ['application/x-mpegurl', 'application/vnd.apple.mpegurl', 'audio/mpegurl'];
const MAX_HTML_CHARS = 2_000_000;
// Only these are accepted as a quality; stray numbers (e.g. 1920 in a file name) are ignored.
const STANDARD_HEIGHTS = [144, 240, 360, 480, 540, 576, 720, 1080, 1440, 2160, 4320];

export type VideoCandidate = {
  url: string;
  label: string;
  height: number | null;
  /** 'hls' = an .m3u8 playlist that must be expanded/downloaded segment by segment. */
  kind: 'file' | 'hls';
  /** v2.3: preferred file name from the cobalt server ("clip.mp4"); when
   *  present it is used for the saved asset instead of the URL's last segment. */
  filename?: string;
};

export type NoVideoReason =
  | 'stream' // DASH (.mpd): unsupported
  | 'embed'
  | 'unknown'
  | 'hls-encrypted'
  | 'hls-live'
  | 'hls-separate-audio'
  | 'hls-unsupported'
  | CobaltReason; // v2.3: why the self-hosted cobalt server could not help

export function isHlsUrl(url: URL): boolean {
  return extensionOf(url) === 'm3u8';
}

export function parseHttpUrl(input: string): URL | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const url = new URL(trimmed);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

function extensionOf(url: URL): string {
  const last = url.pathname.split('/').pop() ?? '';
  return last.includes('.') ? (last.split('.').pop() ?? '').toLowerCase() : '';
}

export function videoExtensionOf(url: URL): string | null {
  const ext = extensionOf(url);
  return VIDEO_EXTENSIONS.includes(ext) ? ext : null;
}

export function qualityLabel(height: number | null): string {
  return height ? `${height}p` : ORIGINAL_LABEL;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x2F;/g, '/');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function metaContent(html: string, names: string[]): string | null {
  for (const name of names) {
    const escaped = escapeRegExp(name);
    const a = new RegExp(
      `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]*content=["']([^"']+)["']`,
      'i',
    ).exec(html);
    if (a?.[1]) {
      return decodeEntities(a[1]);
    }
    const b = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${escaped}["']`,
      'i',
    ).exec(html);
    if (b?.[1]) {
      return decodeEntities(b[1]);
    }
  }
  return null;
}

function metaContents(html: string, name: string): string[] {
  const out: string[] = [];
  const escaped = escapeRegExp(name);
  const re = new RegExp(`<meta\\b[^>]*(?:property|name)=["']${escaped}["'][^>]*>`, 'gi');
  for (const tag of html.match(re) ?? []) {
    const content = attr(tag, 'content');
    if (content) {
      out.push(content);
    }
  }
  return out;
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(
    `(?:^|[\\s"'])${escapeRegExp(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`,
    'i',
  ).exec(tag);
  const value = m?.[1] ?? m?.[2] ?? m?.[3];
  return value === undefined ? null : decodeEntities(value);
}

function validHeight(n: number): number | null {
  return STANDARD_HEIGHTS.includes(n) ? n : null;
}

function heightFromTag(tag: string): number | null {
  for (const name of ['res', 'data-res', 'height', 'data-height', 'size', 'data-quality', 'label', 'title']) {
    const value = attr(tag, name);
    const m = value ? /(\d{3,4})/.exec(value) : null;
    const h = m ? validHeight(Number(m[1])) : null;
    if (h) {
      return h;
    }
  }
  return null;
}

function heightFromUrl(url: URL): number | null {
  const last = url.pathname.split('/').pop() ?? '';
  const m = /(\d{3,4})p/i.exec(last) ?? /[_-](\d{3,4})(?:[_.-]|$)/.exec(last);
  return m ? validHeight(Number(m[1])) : null;
}

function collectJsonLdVideos(node: unknown, out: { src: string; height: number | null }[], depth = 0): void {
  if (depth > 6 || node === null || typeof node !== 'object') {
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((n) => collectJsonLdVideos(n, out, depth + 1));
    return;
  }
  const obj = node as Record<string, unknown>;
  const type = obj['@type'];
  const isVideo = type === 'VideoObject' || (Array.isArray(type) && type.includes('VideoObject'));
  if (isVideo && typeof obj.contentUrl === 'string') {
    out.push({ src: obj.contentUrl, height: validHeight(Number(obj.height)) });
  }
  for (const value of Object.values(obj)) {
    collectJsonLdVideos(value, out, depth + 1);
  }
}

/** Returns every http(s) video URL the page publishes, best quality first. */
export function extractVideoCandidatesFromHtml(rawHtml: string, pageUrl: string): VideoCandidate[] {
  // Cap the parsed size and drop HTML comments (they may contain look-alike tags).
  const html = rawHtml.slice(0, MAX_HTML_CHARS).replace(/<!--[\s\S]*?-->/g, '');
  const raw: { src: string; height: number | null }[] = [];

  const ogHeight = Number(metaContent(html, ['og:video:height']) ?? NaN);
  const ogUrls = ['og:video:secure_url', 'og:video:url', 'og:video', 'twitter:player:stream'].flatMap(
    (name) => metaContents(html, name),
  );
  ogUrls.forEach((src, i) => {
    // og:video:height describes the first og:video only.
    raw.push({ src, height: i === 0 ? validHeight(ogHeight) : null });
  });
  // schema.org: <meta|link itemprop="contentUrl"> and JSON-LD VideoObject.
  for (const tag of html.match(/<(?:meta|link)\b[^>]*itemprop=["']contentUrl["'][^>]*>/gi) ?? []) {
    const src = attr(tag, 'content') ?? attr(tag, 'href');
    if (src) {
      raw.push({ src, height: null });
    }
  }
  for (const block of html.match(/<script\b[^>]*application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi) ?? []) {
    const body = block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '');
    try {
      collectJsonLdVideos(JSON.parse(body), raw);
    } catch {
      /* malformed JSON-LD: ignore */
    }
  }
  for (const tag of html.match(/<source\b[^>]*>/gi) ?? []) {
    const type = attr(tag, 'type');
    const src = attr(tag, 'src');
    if (src && (!type || type.toLowerCase().startsWith('video/') || HLS_MIME.includes(type.toLowerCase()))) {
      raw.push({ src, height: heightFromTag(tag) });
    }
  }
  for (const tag of html.match(/<video\b[^>]*>/gi) ?? []) {
    const src = attr(tag, 'src');
    if (src) {
      raw.push({ src, height: heightFromTag(tag) });
    }
  }

  // .m3u8 URLs mentioned anywhere in the page (e.g. inside player config JSON).
  for (const m of html.replace(/\\\//g, '/').match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/gi) ?? []) {
    raw.push({ src: m, height: null });
  }

  const byUrl = new Map<string, VideoCandidate>();
  for (const item of raw) {
    let resolved: URL;
    try {
      resolved = new URL(decodeEntities(item.src), pageUrl);
    } catch {
      continue;
    }
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      continue;
    }
    if (UNSUPPORTED_EXTENSIONS.includes(extensionOf(resolved))) {
      continue;
    }
    const height = item.height ?? heightFromUrl(resolved);
    const key = resolved.toString();
    const existing = byUrl.get(key);
    if (!existing) {
      byUrl.set(key, {
        url: key,
        label: qualityLabel(height),
        height,
        kind: isHlsUrl(resolved) ? 'hls' : 'file',
      });
    } else if (existing.height === null && height !== null) {
      existing.height = height;
      existing.label = qualityLabel(height);
    }
  }

  const all = [...byUrl.values()];
  const known = all.filter((c) => c.height !== null).sort((a, b) => (b.height ?? 0) - (a.height ?? 0));
  const unknown = all.filter((c) => c.height === null);
  return [...known, ...unknown];
}

export function detectNoVideoReason(html: string): NoVideoReason {
  if (/\.mpd(\?|["'\s>]|$)/i.test(html)) {
    return 'stream';
  }
  if (/<iframe[^>]+src=["'][^"']*(youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com|player)/i.test(html)) {
    return 'embed';
  }
  return 'unknown';
}

/** Not pure: the name includes Date.now() so repeated downloads never collide. */
export function filenameFromUrl(url: URL, fallbackExt = 'mp4'): string {
  let last = url.pathname.split('/').pop() ?? '';
  try {
    last = decodeURIComponent(last);
  } catch {
    /* keep raw */
  }
  const ext = videoExtensionOf(url);
  const base = (ext ? last.slice(0, -(ext.length + 1)) : last)
    .replace(/[^\p{L}\p{N}_-]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return `${base || 'video'}-${Date.now()}.${ext ?? fallbackExt}`;
}

/**
 * v2.3 — same treatment for a preferred full file name coming from the cobalt
 * server ("some clip.mp4"): sanitize the base, keep a known video extension
 * (mp4 otherwise) and stamp it so repeated downloads never collide.
 */
export function uniqueFilenameFromName(name: string): string {
  const dot = name.lastIndexOf('.');
  const rawExt = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  const ext = VIDEO_EXTENSIONS.includes(rawExt) ? rawExt : 'mp4';
  const base = (dot > 0 ? name.slice(0, dot) : name)
    .replace(/[^\p{L}\p{N}_-]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return `${base || 'video'}-${Date.now()}.${ext}`;
}
