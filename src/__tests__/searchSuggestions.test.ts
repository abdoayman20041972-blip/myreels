/**
 * v6.5 — SEARCH SUGGESTIONS + HASHTAG CHIPS (PURE domain logic).
 *
 * Pins the token pipeline: noise stripping, per-video frequency counting,
 * prefix-first suggestion ranking, top-name ranking, and the idle
 * hashtag-row merge (recents first, deduped by normalized text).
 */
import {
  hashtagRow,
  suggestTokens,
  tokenizeName,
  topNameTokens,
} from '../domain/search';

const NAMES = [
  'VID_20240101_مباراة_الأهلي.mp4',
  'مباراة_الزمالك.mp4',
  'مباراة الأهلي والزمالك.mkv',
  'أفلام أكشن جديدة.mp4',
  'أفلام رومانسية.mp4',
  'song_lyrics_vid.mp4',
  'IMG_1234.jpg.mp4',
];

describe('tokenizeName (v6.5)', () => {
  it('strips camera prefixes, extensions and pure numbers', () => {
    const tokens = tokenizeName('VID_20240101_مباراة_الأهلي.mp4');
    expect(tokens).toEqual(['مباراة', 'الأهلي']);
  });

  it('drops filler words and keeps interesting Arabic/Latin tokens', () => {
    expect(tokenizeName('song_lyrics_vid.mp4')).toEqual(['song', 'lyrics']);
    expect(tokenizeName('IMG_1234.jpg.mp4')).toEqual([]);
  });

  it('normalizes tashkeel/tatweel before tokenizing', () => {
    expect(tokenizeName('فيـــديو رياضـة')).toEqual(['رياضة']);
  });
});

describe('suggestTokens (v6.5)', () => {
  it('matches by prefix first, ranked by frequency', () => {
    const suggestions = suggestTokens('مب', NAMES, 5);
    expect(suggestions[0]).toBe('مباراة');
    expect(suggestions).toContain('مباراة');
  });

  it('falls back to contains matches after prefixes', () => {
    const suggestions = suggestTokens('بارا', NAMES, 5);
    expect(suggestions).toContain('مباراة');
  });

  it('empty or whitespace query suggests nothing', () => {
    expect(suggestTokens('', NAMES)).toEqual([]);
    expect(suggestTokens('   ', NAMES)).toEqual([]);
  });

  it('respects the limit', () => {
    expect(suggestTokens('ا', NAMES, 2).length).toBeLessThanOrEqual(2);
  });
});

describe('topNameTokens (v6.5)', () => {
  it('ranks the most repeated names first', () => {
    const top = topNameTokens(NAMES, 3);
    // مباراة appears in 3 videos, أفلام in 2 — both above everything else.
    expect(top[0]).toBe('مباراة');
    expect(top).toContain('أفلام');
    expect(top.length).toBe(3);
  });
});

describe('hashtagRow (v6.5)', () => {
  it('puts recent searches first, then top names, deduped', () => {
    const row = hashtagRow(['أهلا'], NAMES, 12);
    expect(row[0]).toBe('أهلا');
    expect(row[1]).toBe('مباراة'); // top name
    expect(new Set(row).size).toBe(row.length); // no duplicates
  });

  it('dedupes a recent search against the same normalized top name', () => {
    const row = hashtagRow(['مباراة'], NAMES, 12);
    expect(row.filter((entry) => entry === 'مباراة').length).toBe(1);
  });

  it('caps the row at the limit', () => {
    expect(hashtagRow(['أ', 'ب'], NAMES, 4).length).toBeLessThanOrEqual(4);
  });

  it('no recents and no names → empty row', () => {
    expect(hashtagRow([], [], 12)).toEqual([]);
  });
});
