import {
  ORIGINAL_LABEL,
  detectNoVideoReason,
  extractVideoCandidatesFromHtml,
  filenameFromUrl,
  parseHttpUrl,
  videoExtensionOf,
} from '../domain/videoUrl';

describe('videoUrl', () => {
  it('accepts only http(s) urls', () => {
    expect(parseHttpUrl(' https://a.com/x.mp4 ')?.hostname).toBe('a.com');
    expect(parseHttpUrl('ftp://a.com/x.mp4')).toBeNull();
    expect(parseHttpUrl('not a url')).toBeNull();
    expect(parseHttpUrl('')).toBeNull();
  });

  it('detects direct video extensions', () => {
    expect(videoExtensionOf(new URL('https://a.com/v/clip.MP4?x=1'))).toBe('mp4');
    expect(videoExtensionOf(new URL('https://a.com/page'))).toBeNull();
  });

  it('reads og:video in either attribute order and resolves relative urls', () => {
    const a = '<meta property="og:video" content="https://cdn.a.com/v.mp4?a=1&amp;b=2">';
    expect(extractVideoCandidatesFromHtml(a, 'https://a.com/p')[0].url).toBe('https://cdn.a.com/v.mp4?a=1&b=2');
    const b = '<meta content="/media/v.mp4" name="twitter:player:stream">';
    expect(extractVideoCandidatesFromHtml(b, 'https://a.com/p')[0].url).toBe('https://a.com/media/v.mp4');
  });

  it('collects several <source> qualities, best first', () => {
    const html = `<video>
      <source src="/v360.mp4" type="video/mp4" label="360p">
      <source src="/v1080.mp4" type="video/mp4" res="1080">
      <source src="/v720.mp4" type="video/mp4" title="HD 720">
    </video>`;
    const out = extractVideoCandidatesFromHtml(html, 'https://a.com/p');
    expect(out.map((c) => c.label)).toEqual(['1080p', '720p', '360p']);
    expect(out[0].url).toBe('https://a.com/v1080.mp4');
  });

  it('guesses height from the file name and keeps unknown last', () => {
    const html = `<source src="/clip_480p.mp4" type="video/mp4"><source src="/plain.mp4" type="video/mp4">`;
    const out = extractVideoCandidatesFromHtml(html, 'https://a.com/p');
    expect(out.map((c) => c.label)).toEqual(['480p', ORIGINAL_LABEL]);
  });

  it('deduplicates and fills a missing height from a duplicate', () => {
    const html = `<meta property="og:video" content="https://a.com/v.mp4"><source src="https://a.com/v.mp4" type="video/mp4" res="720">`;
    const out = extractVideoCandidatesFromHtml(html, 'https://a.com/p');
    expect(out).toHaveLength(1);
    expect(out[0].label).toBe('720p');
  });

  it('skips streams, non-video types and non-http urls', () => {
    const html = `<source src="/b.mp3" type="audio/mpeg"><source src="/c.mpd" type="video/mp4"><video src="data:video/mp4;base64,AAAA"></video>`;
    expect(extractVideoCandidatesFromHtml(html, 'https://a.com/p')).toEqual([]);
  });

  it('explains why nothing was found', () => {
    expect(detectNoVideoReason('<script>var u="https://a.com/x.mpd"</script>')).toBe('stream');
    expect(detectNoVideoReason('<iframe src="https://www.youtube.com/embed/x"></iframe>')).toBe('embed');
    expect(detectNoVideoReason('<html></html>')).toBe('unknown');
  });

  it('builds a safe filename', () => {
    expect(filenameFromUrl(new URL('https://a.com/my clip!.mp4'))).toMatch(/^my_clip-\d+\.mp4$/);
    expect(filenameFromUrl(new URL('https://a.com/'))).toMatch(/^video-\d+\.mp4$/);
  });

  it('reads several og:video tags and og:video:height', () => {
    const html = `<meta property="og:video" content="https://a.com/a.mp4"><meta property="og:video:height" content="720"><meta property="og:video" content="https://a.com/b.mp4">`;
    const out = extractVideoCandidatesFromHtml(html, 'https://a.com/p');
    expect(out.map((c) => c.url)).toEqual(['https://a.com/a.mp4', 'https://a.com/b.mp4']);
    expect(out[0].label).toBe('720p');
  });

  it('reads a plain <video src> and unquoted attributes', () => {
    expect(extractVideoCandidatesFromHtml('<video src="v.mp4"></video>', 'https://a.com/d/p')[0].url).toBe('https://a.com/d/v.mp4');
    expect(extractVideoCandidatesFromHtml('<video src=/x/v.mp4 controls></video>', 'https://a.com/p')[0].url).toBe('https://a.com/x/v.mp4');
  });

  it('reads itemprop contentUrl and JSON-LD VideoObject (also inside @graph)', () => {
    const a = '<meta itemprop="contentUrl" content="https://a.com/i.mp4">';
    expect(extractVideoCandidatesFromHtml(a, 'https://a.com/p')[0].url).toBe('https://a.com/i.mp4');
    const b = '<script type="application/ld+json">{"@graph":[{"@type":"VideoObject","contentUrl":"https://a.com/j.mp4","height":1080}]}</script>';
    const out = extractVideoCandidatesFromHtml(b, 'https://a.com/p');
    expect(out[0].url).toBe('https://a.com/j.mp4');
    expect(out[0].label).toBe('1080p');
    expect(extractVideoCandidatesFromHtml('<script type="application/ld+json">{bad json</script>', 'https://a.com/p')).toEqual([]);
  });

  it('ignores commented-out tags and non-standard numbers', () => {
    expect(extractVideoCandidatesFromHtml('<!-- <video src="old.mp4"></video> -->', 'https://a.com/p')).toEqual([]);
    const out = extractVideoCandidatesFromHtml('<source src="/clip_1920.mp4" type="video/mp4">', 'https://a.com/p');
    expect(out[0].label).toBe(ORIGINAL_LABEL);
  });

  it('finds HLS playlists in <source>, og:video and inline player config', () => {
    const a = '<source src="/live/master.m3u8" type="application/x-mpegURL">';
    expect(extractVideoCandidatesFromHtml(a, 'https://a.com/p')[0]).toMatchObject({
      url: 'https://a.com/live/master.m3u8',
      kind: 'hls',
    });
    const b = '<meta property="og:video" content="https://a.com/v.m3u8">';
    expect(extractVideoCandidatesFromHtml(b, 'https://a.com/p')[0].kind).toBe('hls');
    const c = '<script>var cfg={"src":"https:\\/\\/cdn.a.com\\/x\\/p.m3u8?t=1"}</script>';
    expect(extractVideoCandidatesFromHtml(c, 'https://a.com/p')[0].url).toBe('https://cdn.a.com/x/p.m3u8?t=1');
  });

  it('marks plain files as kind "file"', () => {
    expect(extractVideoCandidatesFromHtml('<video src="/v.mp4"></video>', 'https://a.com/p')[0].kind).toBe('file');
  });
});
