/**
 * Pure HLS (.m3u8) playlist parsing. No network, no side effects.
 * Supports unencrypted VOD playlists only; everything else is reported via flags
 * so the caller can tell the user exactly why a stream cannot be downloaded.
 */

export type HlsVariant = {
  url: string;
  height: number | null;
  bandwidth: number | null;
  /** True when the audio lives in a separate rendition (we cannot merge it). */
  separateAudio: boolean;
};

export type HlsMaster = { kind: 'master'; variants: HlsVariant[] };

export type HlsMedia = {
  kind: 'media';
  segments: string[];
  initSegment: string | null;
  encrypted: boolean;
  live: boolean;
  byteRange: boolean;
  /** More than one distinct #EXT-X-MAP: segments would need different init segments. */
  multipleInit: boolean;
  container: 'ts' | 'fmp4';
};

export type HlsPlaylist = HlsMaster | HlsMedia;

export function parseAttributes(input: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([A-Z0-9-]+)=("([^"]*)"|[^,]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input)) !== null) {
    out[m[1]] = m[3] !== undefined ? m[3] : m[2];
  }
  return out;
}

function resolveUrl(raw: string, baseUrl: string): string | null {
  try {
    const url = new URL(raw, baseUrl);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function firstUriLineAfter(lines: string[], index: number): string | null {
  for (let i = index + 1; i < lines.length; i += 1) {
    if (!lines[i].startsWith('#')) {
      return lines[i];
    }
  }
  return null;
}

export function parseHls(text: string, baseUrl: string): HlsPlaylist | null {
  const lines = text
    .replace(/^﻿/, '')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines[0] !== '#EXTM3U') {
    return null;
  }

  if (lines.some((l) => l.startsWith('#EXT-X-STREAM-INF:'))) {
    const audioGroups = new Set<string>();
    for (const line of lines) {
      if (line.startsWith('#EXT-X-MEDIA:')) {
        const a = parseAttributes(line.slice('#EXT-X-MEDIA:'.length));
        if (a.TYPE === 'AUDIO' && a.URI && a['GROUP-ID']) {
          audioGroups.add(a['GROUP-ID']);
        }
      }
    }
    const variants: HlsVariant[] = [];
    lines.forEach((line, i) => {
      if (!line.startsWith('#EXT-X-STREAM-INF:')) {
        return;
      }
      const a = parseAttributes(line.slice('#EXT-X-STREAM-INF:'.length));
      const uri = firstUriLineAfter(lines, i);
      const url = uri ? resolveUrl(uri, baseUrl) : null;
      if (!url) {
        return;
      }
      const res = /^(\d+)x(\d+)$/.exec(a.RESOLUTION ?? '');
      variants.push({
        url,
        height: res ? Number(res[2]) : null,
        bandwidth: a.BANDWIDTH ? Number(a.BANDWIDTH) : null,
        separateAudio: a.AUDIO !== undefined && audioGroups.has(a.AUDIO),
      });
    });
    variants.sort((x, y) => (y.height ?? 0) - (x.height ?? 0) || (y.bandwidth ?? 0) - (x.bandwidth ?? 0));
    return variants.length > 0 ? { kind: 'master', variants } : null;
  }

  let encrypted = false;
  let ended = false;
  let byteRange = false;
  let initSegment: string | null = null;
  let multipleInit = false;
  const segments: string[] = [];
  for (const line of lines) {
    if (line.startsWith('#EXT-X-KEY:')) {
      const a = parseAttributes(line.slice('#EXT-X-KEY:'.length));
      if (a.METHOD && a.METHOD !== 'NONE') {
        encrypted = true;
      }
    } else if (line.startsWith('#EXT-X-MAP:')) {
      const a = parseAttributes(line.slice('#EXT-X-MAP:'.length));
      const mapUrl = a.URI ? resolveUrl(a.URI, baseUrl) : null;
      if (initSegment && mapUrl && mapUrl !== initSegment) {
        multipleInit = true;
      }
      initSegment = initSegment ?? mapUrl;
      if (a.BYTERANGE) {
        byteRange = true;
      }
    } else if (line.startsWith('#EXT-X-BYTERANGE')) {
      byteRange = true;
    } else if (line === '#EXT-X-ENDLIST') {
      ended = true;
    } else if (!line.startsWith('#')) {
      const url = resolveUrl(line, baseUrl);
      if (url) {
        segments.push(url);
      }
    }
  }
  if (segments.length === 0) {
    return null;
  }
  const looksFmp4 = segments.some((s) => /\.(m4s|mp4|cmfv|cmfa)(\?|$)/i.test(s));
  return {
    kind: 'media',
    segments,
    initSegment,
    encrypted,
    live: !ended,
    byteRange,
    multipleInit,
    container: initSegment || looksFmp4 ? 'fmp4' : 'ts',
  };
}
