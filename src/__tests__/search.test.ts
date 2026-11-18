import { matchesQuery, normalizeSearchText } from '../domain/search';

/**
 * Phase 5 — library search matching. Real gallery filenames are messy:
 * tashkeel from OTT downloads, tatweel, ALL-CAPS camera prefixes, double
 * spaces. Normalization on both sides must make all of these findable.
 *
 * v6.8.1 — Arabic letter-form folding (أ/إ/آ/ٱ→ا, ى→ي, ة→ه, ؤ→و, ئ→ي),
 * eastern digit folding, and single-typo tolerance (Levenshtein 1 for
 * 4+ letter query words, 2 for 7+).
 */
describe('normalizeSearchText', () => {
  it('lowercases Latin text', () => {
    expect(normalizeSearchText('VID_2026.MP4')).toBe('vid_2026.mp4');
  });

  it('strips Arabic tashkeel but keeps the letters', () => {
    expect(normalizeSearchText('فِيلْمُ العائلة')).toBe('فيلم العايله');
  });

  it('strips tatweel', () => {
    expect(normalizeSearchText('فيـــديو')).toBe('فيديو');
  });

  it('collapses whitespace runs and trims', () => {
    expect(normalizeSearchText('  مقطع   رياضة  ')).toBe('مقطع رياضه');
  });

  it('folds the alef variants into plain alef (أ إ آ ٱ → ا)', () => {
    expect(normalizeSearchText('أحمد إسلام آمنة')).toBe('احمد اسلام امنه');
    expect(normalizeSearchText('ٱ robot')).toBe('ا robot');
  });

  it('folds ى → ي, ة → ه, ؤ → و, ئ → ي', () => {
    expect(normalizeSearchText('على شاطئ مؤلم')).toBe('علي شاطي مولم');
    expect(normalizeSearchText('مدرسة')).toBe('مدرسه');
  });

  it('converts Arabic and Persian digits to ASCII', () => {
    expect(normalizeSearchText('الحلقة ١٢٣')).toBe('الحلقه 123');
    expect(normalizeSearchText('۴۵۶')).toBe('456');
  });
});

describe('matchesQuery', () => {
  it('matches a plain substring regardless of case', () => {
    expect(matchesQuery('VID_20260101_120000.mp4', 'vid_2026')).toBe(true);
    expect(matchesQuery('MyHolidayVideo.mp4', 'holiday')).toBe(true);
  });

  it('matches Arabic text with tashkeel against an unvocalized query', () => {
    expect(matchesQuery('مُقتَطَف مُباراة', 'مقتطف مباراة')).toBe(true);
  });

  it('matches a query typed WITH tashkeel against a plain filename', () => {
    expect(matchesQuery('مقاطع كرة', 'مُقاطِع')).toBe(true);
  });

  it('matches across collapsed double spaces', () => {
    expect(matchesQuery('my  trip  video.mp4', 'my trip')).toBe(true);
  });

  it('ignores tatweel in the filename', () => {
    expect(matchesQuery('مســلسل الحلقة 1.mp4', 'مسلسل')).toBe(true);
  });

  it('does not match a different word', () => {
    expect(matchesQuery('عيد ميلاد.mp4', 'رأس السنة')).toBe(false);
  });

  it('treats an empty query as no match (search is opt-in)', () => {
    expect(matchesQuery('anything.mp4', '')).toBe(false);
    expect(matchesQuery('anything.mp4', '   ')).toBe(false);
  });

  it('folds presentation forms: searching with keyboard Alef matches Lam-Alef', () => {
    // NFKC turns the lam-alef ligature into lam + alef.
    expect(matchesQuery('حلا الترك.mp4', 'حلا')).toBe(true);
  });

  // ── v6.8.1 — letter-form folding on both sides ──

  it('finds «أحمد» when the user types plain alef (احمد)', () => {
    expect(matchesQuery('أحمد في المصنع.mp4', 'احمد')).toBe(true);
    expect(matchesQuery('احمد في المصنع.mp4', 'أحمد')).toBe(true);
  });

  it('finds «مدرسة» when the user types «مدرسه» (ة ↔ ه)', () => {
    expect(matchesQuery('مدرسة وطنية.mp4', 'مدرسه')).toBe(true);
    expect(matchesQuery('مدرسه وطنيه.mp4', 'مدرسة')).toBe(true);
  });

  it('finds «على» when the user types «علي» (ى ↔ ي)', () => {
    expect(matchesQuery('على وخالد.mp4', 'علي')).toBe(true);
    expect(matchesQuery('علي وخالد.mp4', 'على')).toBe(true);
  });

  // ── v6.8.1 — single-typo (Levenshtein) tolerance ──

  it('matches a 4+ letter word with one missing letter (فيلم → فلم)', () => {
    expect(matchesQuery('فلم رعب.mp4', 'فيلم')).toBe(true);
  });

  it('matches a 7+ letter word within distance 2 (الافلام → افلام)', () => {
    expect(matchesQuery('افلام عائلية.mp4', 'الافلام')).toBe(true);
  });

  it('does NOT fuzzy-match words shorter than 4 letters', () => {
    // لبن (3) vs لبان: distance 1, but short words stay exact.
    expect(matchesQuery('لبان.mp4', 'لبن')).toBe(false);
  });

  it('does not match two unrelated words that merely share letters', () => {
    expect(matchesQuery('مدرسة.mp4', 'مسلة')).toBe(false);
  });

  it('still requires EVERY word of a multi-word query to hit', () => {
    expect(matchesQuery('مدرسة النور.mp4', 'مدرسه النور')).toBe(true);
    expect(matchesQuery('مدرسة النور.mp4', 'مدرسه الظلام')).toBe(false);
  });
});
