import {
  cobaltRequestBody,
  isLoopbackServerUrl,
  isSocialVideoHost,
  mapCobaltResponse,
  normalizeCobaltServerUrl,
} from '../domain/cobalt';
import { uniqueFilenameFromName } from '../domain/videoUrl';

describe('cobalt server url normalization', () => {
  it('adds the protocol and strips trailing slashes', () => {
    expect(normalizeCobaltServerUrl('my-cobalt.render.com')).toBe('https://my-cobalt.render.com');
    expect(normalizeCobaltServerUrl('https://a.com/')).toBe('https://a.com');
    expect(normalizeCobaltServerUrl('http://a.com///')).toBe('http://a.com');
  });

  it('keeps a subpath (instances served under /api) without a trailing slash', () => {
    expect(normalizeCobaltServerUrl('https://a.com/api/')).toBe('https://a.com/api');
    expect(normalizeCobaltServerUrl('a.com/api')).toBe('https://a.com/api');
  });

  it('respects an explicit http:// even for a public host', () => {
    expect(normalizeCobaltServerUrl('http://example.com')).toBe('http://example.com');
    expect(normalizeCobaltServerUrl('HTTP://example.com/')).toBe('http://example.com');
  });

  it('keeps a Termux loopback URL exactly as typed', () => {
    expect(normalizeCobaltServerUrl('http://127.0.0.1:9000')).toBe('http://127.0.0.1:9000');
    expect(normalizeCobaltServerUrl('http://127.0.0.1:9000/')).toBe('http://127.0.0.1:9000');
    expect(normalizeCobaltServerUrl('http://localhost:9000')).toBe('http://localhost:9000');
  });

  it('defaults to http:// for the phone itself and the local network', () => {
    expect(normalizeCobaltServerUrl('127.0.0.1:9000')).toBe('http://127.0.0.1:9000');
    expect(normalizeCobaltServerUrl('localhost:9000')).toBe('http://localhost:9000');
    expect(normalizeCobaltServerUrl('localhost')).toBe('http://localhost');
    expect(normalizeCobaltServerUrl('192.168.1.20:9000')).toBe('http://192.168.1.20:9000');
    expect(normalizeCobaltServerUrl('10.0.0.5:9000')).toBe('http://10.0.0.5:9000');
    expect(normalizeCobaltServerUrl('172.16.5.4:9000')).toBe('http://172.16.5.4:9000');
    expect(normalizeCobaltServerUrl('127.0.0.1:9000/api/')).toBe('http://127.0.0.1:9000/api');
  });

  it('defaults to https:// for public hosts without a protocol', () => {
    expect(normalizeCobaltServerUrl('example.com')).toBe('https://example.com');
    expect(normalizeCobaltServerUrl('example.com/')).toBe('https://example.com');
    expect(normalizeCobaltServerUrl('example.com:8080')).toBe('https://example.com:8080');
  });

  it('never mistakes public look-alikes for local addresses', () => {
    expect(normalizeCobaltServerUrl('172.32.1.5')).toBe('https://172.32.1.5');
    expect(normalizeCobaltServerUrl('192.169.1.1')).toBe('https://192.169.1.1');
    expect(normalizeCobaltServerUrl('104.0.0.1')).toBe('https://104.0.0.1');
    expect(normalizeCobaltServerUrl('localhost.example.com')).toBe('https://localhost.example.com');
  });

  it('detects which normalized URLs point back at the phone (Termux)', () => {
    expect(isLoopbackServerUrl('http://127.0.0.1:9000')).toBe(true);
    expect(isLoopbackServerUrl('http://localhost:9000')).toBe(true);
    expect(isLoopbackServerUrl('http://127.8.4.3:9000')).toBe(true);
    expect(isLoopbackServerUrl('https://my-cobalt.render.com')).toBe(false);
    expect(isLoopbackServerUrl('http://192.168.1.20:9000')).toBe(false); // LAN ≠ the phone itself
    expect(isLoopbackServerUrl('not a url')).toBe(false);
  });

  it('rejects empty input and garbage', () => {
    expect(normalizeCobaltServerUrl('')).toBeNull();
    expect(normalizeCobaltServerUrl('   ')).toBeNull();
    expect(normalizeCobaltServerUrl('not a url')).toBeNull();
    expect(normalizeCobaltServerUrl('http://')).toBeNull();
  });
});

describe('social host routing', () => {
  it('routes the big platforms and their subdomains', () => {
    const hosts = [
      'tiktok.com',
      'vm.tiktok.com',
      'www.instagram.com',
      'instagr.am',
      'x.com',
      'twitter.com',
      'youtu.be',
      'm.youtube.com',
      'facebook.com',
      'fb.watch',
      'reddit.com',
      't.me',
    ];
    for (const h of hosts) {
      expect(isSocialVideoHost(h)).toBe(true);
    }
  });

  it('does not route look-alikes or unrelated hosts', () => {
    const hosts = [
      'example.com',
      'tiktok.com.evil.io', // suffix trick must fail
      'notinstagram.com',
      'a.youtube.co.uk',
      'myreels.local',
    ];
    for (const h of hosts) {
      expect(isSocialVideoHost(h)).toBe(false);
    }
  });
});

describe('cobalt request body', () => {
  it('asks for the best quality with clean file names', () => {
    const body = cobaltRequestBody('https://vt.tiktok.com/abc/');
    expect(body.url).toBe('https://vt.tiktok.com/abc/');
    expect(body.videoQuality).toBe('1080');
    expect(body.filenameStyle).toBe('basic');
    expect(body.downloadMode).toBe('auto');
  });
});

/** Narrows the mapped result to its error reason (fails loudly on an ok). */
function reasonOf(json: unknown): string {
  const out = mapCobaltResponse(json);
  if (out.status !== 'error') {
    throw new Error('expected an error result');
  }
  return out.reason;
}

describe('cobalt response mapping', () => {
  it('maps tunnel to one file candidate and keeps the server filename', () => {
    const out = mapCobaltResponse({ status: 'tunnel', url: 'https://s/t/1', filename: 'clip.mp4' });
    expect(out).toEqual({
      status: 'ok',
      candidates: [{ url: 'https://s/t/1', label: 'الأصلية', height: null, kind: 'file', filename: 'clip.mp4' }],
    });
  });

  it('maps redirect without a filename too', () => {
    const out = mapCobaltResponse({ status: 'redirect', url: 'https://cdn/x.mp4' });
    expect(out.status).toBe('ok');
    if (out.status === 'ok') {
      expect(out.candidates).toHaveLength(1);
      expect(out.candidates[0].filename).toBeUndefined();
    }
  });

  it('rejects non-http tunnel urls', () => {
    expect(reasonOf({ status: 'tunnel', url: 'file:///etc' })).toBe('cobalt-invalid');
    expect(reasonOf({ status: 'tunnel' })).toBe('cobalt-invalid');
  });

  it('maps a picker to numbered VIDEO candidates only (carousels)', () => {
    const out = mapCobaltResponse({
      status: 'picker',
      picker: [
        { type: 'photo', url: 'https://s/1.jpg' },
        { type: 'video', url: 'https://s/1.mp4' },
        { type: 'video', url: 'https://s/2.mp4' },
        { type: 'photo', url: 'https://s/2.jpg' },
      ],
    });
    expect(out.status).toBe('ok');
    if (out.status === 'ok') {
      expect(out.candidates.map((c) => c.url)).toEqual(['https://s/1.mp4', 'https://s/2.mp4']);
      expect(out.candidates.map((c) => c.label)).toEqual(['فيديو 1', 'فيديو 2']);
      expect(out.candidates.every((c) => c.kind === 'file')).toBe(true);
    }
  });

  it('a photos-only picker reports no video', () => {
    expect(
      reasonOf({ status: 'picker', picker: [{ type: 'photo', url: 'https://s/1.jpg' }] }),
    ).toBe('cobalt-no-video');
  });

  it('maps the documented error codes to user-facing reasons', () => {
    expect(reasonOf({ status: 'error', error: { code: 'error.api.auth.turnstile.missing' } })).toBe(
      'cobalt-turnstile',
    );
    expect(reasonOf({ status: 'error', error: { code: 'error.api.auth.key.invalid' } })).toBe('cobalt-auth');
    expect(reasonOf({ status: 'error', error: { code: 'error.api.service.unsupported' } })).toBe(
      'cobalt-unsupported',
    );
    expect(reasonOf({ status: 'error', error: { code: 'error.api.link.invalid' } })).toBe('cobalt-unsupported');
    expect(reasonOf({ status: 'error', error: { code: 'error.api.fetch.rate' } })).toBe('cobalt-busy');
    expect(reasonOf({ status: 'error', error: { code: 'error.api.content.video.age' } })).toBe('cobalt-private');
    expect(reasonOf({ status: 'error', error: { code: 'error.api.content.video.region' } })).toBe(
      'cobalt-private',
    );
    expect(reasonOf({ status: 'error', error: { code: 'error.api.content.video.unavailable' } })).toBe(
      'cobalt-no-video',
    );
    expect(reasonOf({ status: 'error', error: { code: 'error.api.generic' } })).toBe('cobalt-no-video');
    expect(reasonOf({ status: 'error', error: {} })).toBe('cobalt-no-video');
  });

  it('treats garbage and unknown statuses as an invalid server', () => {
    expect(reasonOf(null)).toBe('cobalt-invalid');
    expect(reasonOf('ok')).toBe('cobalt-invalid');
    expect(reasonOf({})).toBe('cobalt-invalid');
    expect(reasonOf({ status: 'local-processing' })).toBe('cobalt-invalid');
  });
});

describe('uniqueFilenameFromName', () => {
  it('sanitizes, timestamps and keeps a known extension', () => {
    expect(uniqueFilenameFromName('my clip: tiktok.mp4')).toMatch(/^my_clip_tiktok-\d+\.mp4$/);
    expect(uniqueFilenameFromName('فيديو ريلز.webm')).toMatch(/^فيديو_ريلز-\d+\.webm$/);
  });

  it('falls back to mp4 without a usable extension', () => {
    expect(uniqueFilenameFromName('clip')).toMatch(/^clip-\d+\.mp4$/);
    expect(uniqueFilenameFromName('clip.xyz')).toMatch(/^clip-\d+\.mp4$/);
  });

  it('never returns an empty base', () => {
    expect(uniqueFilenameFromName('...')).toMatch(/^video-\d+\.mp4$/);
  });
});
