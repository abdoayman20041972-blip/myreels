import { matchesQuery, normalizeSearchText } from '../domain/search';

/**
 * Phase 5 — library search matching. Real gallery filenames are messy:
 * tashkeel from OTT downloads, tatweel, ALL-CAPS camera prefixes, double
 * spaces. Normalization on both sides must make all of these findable.
 */
describe('normalizeSearchText', () => {
  it('lowercases Latin text', () => {
    expect(normalizeSearchText('VID_2026.MP4')).toBe('vid_2026.mp4');
  });

  it('strips Arabic tashkeel but keeps the letters', () => {
    expect(normalizeSearchText('فِيلْمُ العائلة')).toBe('فيلم العائلة');
  });

  it('strips tatweel', () => {
    expect(normalizeSearchText('فيـــديو')).toBe('فيديو');
  });

  it('collapses whitespace runs and trims', () => {
    expect(normalizeSearchText('  مقطع   رياضة  ')).toBe('مقطع رياضة');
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
});
