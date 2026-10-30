import { parseAttributes, parseHls } from '../domain/hls';

const MASTER = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="en",URI="audio/en.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360
360/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1280x720,CODECS="avc1.4d401f,mp4a.40.2"
720/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=1500000,RESOLUTION=854x480,AUDIO="aud"
480/index.m3u8
#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=100000,URI="iframe.m3u8"`;

const MEDIA_TS = `#EXTM3U
#EXT-X-TARGETDURATION:6
#EXTINF:6.0,
seg0.ts
#EXTINF:6.0,
/abs/seg1.ts?x=1
#EXT-X-ENDLIST`;

describe('hls', () => {
  it('parses attributes with quoted commas', () => {
    expect(parseAttributes('BANDWIDTH=1,CODECS="a,b",RESOLUTION=1x2')).toEqual({
      BANDWIDTH: '1',
      CODECS: 'a,b',
      RESOLUTION: '1x2',
    });
  });

  it('parses a master playlist, best first, flags separate audio, ignores I-frame lists', () => {
    const p = parseHls(MASTER, 'https://a.com/v/master.m3u8');
    expect(p?.kind).toBe('master');
    if (p?.kind !== 'master') return;
    expect(p.variants.map((v) => v.height)).toEqual([720, 480, 360]);
    expect(p.variants[0].url).toBe('https://a.com/v/720/index.m3u8');
    expect(p.variants.map((v) => v.separateAudio)).toEqual([false, true, false]);
  });

  it('parses a TS media playlist and resolves relative urls', () => {
    const p = parseHls(MEDIA_TS, 'https://a.com/v/720/index.m3u8');
    expect(p?.kind).toBe('media');
    if (p?.kind !== 'media') return;
    expect(p.segments).toEqual(['https://a.com/v/720/seg0.ts', 'https://a.com/abs/seg1.ts?x=1']);
    expect(p.container).toBe('ts');
    expect(p.live).toBe(false);
    expect(p.encrypted).toBe(false);
  });

  it('detects fMP4 init segment, encryption, live and byte ranges', () => {
    const fm = parseHls('#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:4,\na.m4s\n#EXT-X-ENDLIST', 'https://a.com/p.m3u8');
    expect(fm).toMatchObject({ kind: 'media', container: 'fmp4', initSegment: 'https://a.com/init.mp4' });
    const enc = parseHls('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k"\n#EXTINF:4,\na.ts\n#EXT-X-ENDLIST', 'https://a.com/p.m3u8');
    expect(enc).toMatchObject({ encrypted: true });
    const none = parseHls('#EXTM3U\n#EXT-X-KEY:METHOD=NONE\n#EXTINF:4,\na.ts\n#EXT-X-ENDLIST', 'https://a.com/p.m3u8');
    expect(none).toMatchObject({ encrypted: false });
    const live = parseHls('#EXTM3U\n#EXTINF:4,\na.ts', 'https://a.com/p.m3u8');
    expect(live).toMatchObject({ live: true });
    const multi = parseHls('#EXTM3U\n#EXT-X-MAP:URI="i1.mp4"\n#EXTINF:4,\na.m4s\n#EXT-X-DISCONTINUITY\n#EXT-X-MAP:URI="i2.mp4"\n#EXTINF:4,\nb.m4s\n#EXT-X-ENDLIST', 'https://a.com/p.m3u8');
    expect(multi).toMatchObject({ multipleInit: true, initSegment: 'https://a.com/i1.mp4' });
    const same = parseHls('#EXTM3U\n#EXT-X-MAP:URI="i.mp4"\n#EXTINF:4,\na.m4s\n#EXT-X-MAP:URI="i.mp4"\n#EXTINF:4,\nb.m4s\n#EXT-X-ENDLIST', 'https://a.com/p.m3u8');
    expect(same).toMatchObject({ multipleInit: false });
    const br = parseHls('#EXTM3U\n#EXT-X-BYTERANGE:100@0\n#EXTINF:4,\na.ts\n#EXT-X-ENDLIST', 'https://a.com/p.m3u8');
    expect(br).toMatchObject({ byteRange: true });
  });

  it('returns null for non-playlists and empty playlists', () => {
    expect(parseHls('<html></html>', 'https://a.com')).toBeNull();
    expect(parseHls('#EXTM3U\n#EXT-X-ENDLIST', 'https://a.com')).toBeNull();
  });
});
