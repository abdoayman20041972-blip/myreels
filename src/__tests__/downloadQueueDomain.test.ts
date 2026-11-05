import {
  MAX_QUEUE_CONCURRENT,
  extractUrls,
  isPickerCarousel,
  pickBestCandidate,
  splitLinkLines,
} from '../domain/downloadQueue';
import type { VideoCandidate } from '../domain/videoUrl';

/** v5.1 — pure helpers of the download queue. */
describe('downloadQueue domain', () => {
  describe('splitLinkLines', () => {
    it('splits, trims and drops empties', () => {
      expect(splitLinkLines('  https://a.dev/1 \n\nhttps://b.dev/2\r\n  \n')).toEqual([
        'https://a.dev/1',
        'https://b.dev/2',
      ]);
    });

    it('de-duplicates while keeping the first occurrence order', () => {
      expect(splitLinkLines('https://a.dev/1\nhttps://b.dev/2\nhttps://a.dev/1')).toEqual([
        'https://a.dev/1',
        'https://b.dev/2',
      ]);
    });

    it('returns empty for blank input', () => {
      expect(splitLinkLines('')).toEqual([]);
      expect(splitLinkLines(' \n \n')).toEqual([]);
    });
  });

  describe('extractUrls', () => {
    it('finds a URL inside arbitrary share text', () => {
      expect(extractUrls('شاهد هذا الفيديو الرهيب\n\nhttps://vt.tiktok.com/ZSabcdef/')).toEqual([
        'https://vt.tiktok.com/ZSabcdef/',
      ]);
    });

    it('finds several URLs and de-duplicates', () => {
      const text = 'https://a.dev/1 and https://b.dev/2 plus again https://a.dev/1';
      expect(extractUrls(text)).toEqual(['https://a.dev/1', 'https://b.dev/2']);
    });

    it('strips trailing punctuation and wrapping parentheses', () => {
      expect(extractUrls('(see https://a.dev/x).')).toEqual(['https://a.dev/x']);
    });

    it('keeps balanced parentheses inside a URL (wiki style)', () => {
      expect(extractUrls('https://en.wikipedia.org/wiki/Video_(file)')).toEqual([
        'https://en.wikipedia.org/wiki/Video_(file)',
      ]);
    });

    it('ignores text without URLs', () => {
      expect(extractUrls('مرحبا بكم لا يوجد رابط هنا')).toEqual([]);
    });
  });

  describe('isPickerCarousel', () => {
    const file = (label: string): VideoCandidate => ({
      url: 'https://x.dev/v',
      label,
      height: null,
      kind: 'file',
    });

    it('detects the numbered picker labels', () => {
      expect(isPickerCarousel([file('فيديو 1'), file('فيديو 2'), file('فيديو 3')])).toBe(true);
    });

    it('rejects quality variants and single items', () => {
      expect(isPickerCarousel([file('1080p'), file('720p')])).toBe(false);
      expect(isPickerCarousel([file('فيديو 1')])).toBe(false);
      expect(isPickerCarousel([])).toBe(false);
    });
  });

  describe('pickBestCandidate', () => {
    it('chooses the tallest HLS variant', () => {
      const candidates: VideoCandidate[] = [
        { url: 'https://x.dev/360', label: '360p', height: 360, kind: 'hls' },
        { url: 'https://x.dev/1080', label: '1080p', height: 1080, kind: 'hls' },
        { url: 'https://x.dev/720', label: '720p', height: 720, kind: 'hls' },
      ];
      expect(pickBestCandidate(candidates).url).toBe('https://x.dev/1080');
    });

    it('falls back to the first when heights are unknown', () => {
      const candidates: VideoCandidate[] = [
        { url: 'https://x.dev/a', label: 'الأصلية', height: null, kind: 'file' },
        { url: 'https://x.dev/b', label: 'الأصلية', height: null, kind: 'file' },
      ];
      expect(pickBestCandidate(candidates).url).toBe('https://x.dev/a');
    });
  });

  it('keeps the concurrency bound at 2', () => {
    expect(MAX_QUEUE_CONCURRENT).toBe(2);
  });
});
