/**
 * v6.5 — SEARCH SUGGESTIONS + HASHTAG CHIPS (PURE domain logic).
 *
 * Pins the token pipeline: noise stripping, per-video frequency counting,
 * prefix-first suggestion ranking, top-name ranking, and the idle
 * hashtag-row merge (recents first, deduped by normalized text).
 *
 * v6.8.1 — tokens now come out of the FOLDED normalizer (أ→ا, ة→ه, ى→ي…),
 * and the suggestion matcher gained the same single-typo tolerance as the
 * search itself.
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
    // v6.8.1 — tokens are FOLDED: مباراة → مباراه, الأهلي → الاهلي.
    const tokens = tokenizeName('VID_20240101_مباراة_الأهلي.mp4');
    expect(tokens).toEqual(['مباراه', 'الاهلي']);
  });

  it('drops filler words and keeps interesting Arabic/Latin tokens', () => {
    expect(tokenizeName('song_lyrics_vid.mp4')).toEqual(['song', 'lyrics']);
    expect(tokenizeName('IMG_1234.jpg.mp4')).toEqual([]);
  });

  it('normalizes tashkeel/tatweel before tokenizing', () => {
    // v6.8.1 — رياضة folds to رياضه.
    expect(tokenizeName('فيـــديو رياضـة')).toEqual(['رياضه']);
  });

  it('folds noise words the same way as real tokens (ة ↔ ه)', () => {
    // «صورة» and «صوره» must BOTH count as noise after folding — only the
    // folded «العايله» survives from either filename.
    expect(tokenizeName('صورة العائلة.jpg.mp4')).toEqual(['العايله']);
    expect(tokenizeName('صوره العائلة.jpg.mp4')).toEqual(['العايله']);
  });
});

describe('suggestTokens (v6.5)', () => {
  it('matches by prefix first, ranked by frequency', () => {
    const suggestions = suggestTokens('مب', NAMES, 5);
    expect(suggestions[0]).toBe('مباراه');
    expect(suggestions).toContain('مباراه');
  });

  it('falls back to contains matches after prefixes', () => {
    const suggestions = suggestTokens('بارا', NAMES, 5);
    expect(suggestions).toContain('مباراه');
  });

  it('empty or whitespace query suggests nothing', () => {
    expect(suggestTokens('', NAMES)).toEqual([]);
    expect(suggestTokens('   ', NAMES)).toEqual([]);
  });

  it('respects the limit', () => {
    expect(suggestTokens('ا', NAMES, 2).length).toBeLessThanOrEqual(2);
  });

  // ── v6.8.1 — letter-form folding ──

  it('suggests «احمد» for names written with hamza (أحمد)', () => {
    expect(suggestTokens('احمد', ['أحمد والاصدقاء.mp4', 'احمد الثاني.mp4'], 5)).toContain('احمد');
  });

  it('suggests «مدرسه» for names written with ة (مدرسة)', () => {
    expect(suggestTokens('مدرسه', ['مدرسة الاناشيد.mp4'], 5)).toContain('مدرسه');
  });

  it('suggests «علي» for names written with ى (على)', () => {
    expect(suggestTokens('علي', ['على المنصة.mp4'], 5)).toContain('علي');
  });

  // ── v6.8.1 — single-typo (Levenshtein) tolerance ──

  it('suggests a token one letter away from the typed word (فيلم → فلم)', () => {
    expect(suggestTokens('فيلم', ['فلم رعب.mp4'], 5)).toContain('فلم');
  });

  it('ranks direct prefix hits before fuzzy hits', () => {
    const suggestions = suggestTokens('فلم', ['فلم رعب.mp4', 'فيلم وثائقي.mp4'], 5);
    expect(suggestions[0]).toBe('فلم');
  });

  it('does not fuzzy-suggest for words shorter than 4 letters', () => {
    expect(suggestTokens('قهو', ['قهوة الصباح.mp4'], 5)).toEqual(['قهوه']);
    expect(suggestTokens('قها', ['قهوة الصباح.mp4'], 5)).toEqual([]);
  });
});

describe('topNameTokens (v6.5)', () => {
  it('ranks the most repeated names first', () => {
    const top = topNameTokens(NAMES, 3);
    // مباراه appears in 3 videos, افلام in 2 — both above everything else.
    expect(top[0]).toBe('مباراه');
    expect(top).toContain('افلام');
    expect(top.length).toBe(3);
  });
});

describe('hashtagRow (v6.5)', () => {
  it('puts recent searches first, then top names, deduped', () => {
    const row = hashtagRow(['أهلا'], NAMES, 12);
    expect(row[0]).toBe('أهلا');
    expect(row[1]).toBe('مباراه'); // top name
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
