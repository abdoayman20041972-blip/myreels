/**
 * PART-2 audit tests (handoff item 4 — Unicode / RTL / bidi edge battery).
 *
 * Gallery filenames on an Arabic-first device are the messiest input the app
 * handles: tashkeel, tatweel, zero-width joiners inside presentation-form
 * ligatures, RLM/LRM bidi controls, Arabic-Indic vs Persian digits, mixed
 * Arabic/Latin scripts and 4-byte emoji. This battery pins the behavior of
 * the two boundaries that touch such names:
 *
 *  - sanitizeFilename (the FILE-SYSTEM boundary): unsafe chars neutralized,
 *    no empty result, byte-budget respected, surrogate pairs never split,
 *    and — deliberately — Arabic marks/bidi controls are PRESERVED (they are
 *    legal filename characters; only the UI display layer normalizes).
 *  - normalizeSearchText / matchesQuery (the SEARCH boundary): idempotent
 *    normalization, symmetric folding, digit folding, and the typo-tolerance
 *    budget boundaries.
 *
 * Everything here documents ACTUAL behavior; where a gap exists it is noted
 * in AUDIT_REPORT.md, not silently "fixed" by a test expectation.
 */
import { sanitizeFilename } from '../domain/filename';
import { matchesQuery, normalizeSearchText, tokenizeName } from '../domain/search';
import { displayVideoName } from '../domain/displayName';

const TASHKEEL = '\u064B\u0651\u064E'; // fathatan + shadda + fatha
const TATWEEL = '\u0640';
const ZWJ = '\u200D';
const RLM = '\u200F';
const LRM = '\u200E';
const ARABIC_INDIC_DIGITS = '\u0661\u0662\u0663'; // ١٢٣
const PERSIAN_DIGITS = '\u06F4\u06F5'; // ۴۵
const EMOJI = '\u{1F60E}'; // 4-byte code point

function isLoneSurrogate(s: string): boolean {
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    const isHigh = c >= 0xd800 && c <= 0xdbff;
    const isLow = c >= 0xdc00 && c <= 0xdfff;
    if (isHigh || isLow) {
      const next = s.charCodeAt(i + 1);
      const pairOk =
        isHigh && next >= 0xdc00 && next <= 0xdfff ? true : isLow && i > 0 ? false : false;
      if (!pairOk) {
        return true;
      }
      i += 1; // consumed the low half of a valid pair
    }
  }
  return false;
}

describe('sanitizeFilename — Arabic/bidi/unicode edges', () => {
  it('neutralizes path separators, controls and the reserved set', () => {
    expect(sanitizeFilename('a/b\\c:d*e?f"g<h>i|j')).toBe('a_b_c_d_e_f_g_h_i_j');
    expect(sanitizeFilename('con\u0000trol\u001fchars')).toBe('con_trol_chars');
    expect(sanitizeFilename('per\u007fcent')).toBe('per_cent');
  });

  it('PRESERVES Arabic marks, bidi controls and ZWJ (legal filename bytes)', () => {
    // The fs boundary must not rewrite what the user named the file; only
    // genuinely unsafe characters are touched.
    expect(sanitizeFilename(`في${TATWEEL}ديو.mp4`)).toBe(`في${TATWEEL}ديو.mp4`);
    expect(sanitizeFilename(`${RLM}تقرير.pdf`)).toBe(`${RLM}تقرير.pdf`);
    expect(sanitizeFilename(`دا${LRM}تا.bin`)).toBe(`دا${LRM}تا.bin`);
    expect(sanitizeFilename(`لا${ZWJ}بس.mp4`)).toBe(`لا${ZWJ}بس.mp4`);
  });

  it('tashkeel-only decorations are preserved too (not stripped here)', () => {
    expect(sanitizeFilename(`في${TASHKEEL}لم.mp4`)).toBe(`في${TASHKEEL}لم.mp4`);
  });

  it('never returns an empty segment and strips leading dots', () => {
    expect(sanitizeFilename('')).toBe('video');
    expect(sanitizeFilename('   ')).toBe('video');
    expect(sanitizeFilename('.hidden')).toBe('hidden');
    expect(sanitizeFilename('..')).toBe('video');
    expect(sanitizeFilename('///')).toBe('___');
  });

  it('keeps a recognized (<= 5 char) extension, folds long tails into the base', () => {
    expect(sanitizeFilename('clip.mp4')).toBe('clip.mp4');
    expect(sanitizeFilename('my.long.name.template')).toBe('my.long.name.template');
  });

  it('respects the 120-byte base budget and never splits a surrogate pair', () => {
    // 40 emoji = 160 UTF-8 bytes -> truncated before the budget; every
    // remaining emoji must still be a COMPLETE pair.
    const fortyEmoji = EMOJI.repeat(40);
    const out = sanitizeFilename(fortyEmoji);
    expect(isLoneSurrogate(out)).toBe(false);
    expect([...out].length).toBeLessThanOrEqual(30); // 120 bytes / 4 per emoji

    // Arabic-heavy name: 2 bytes/char in UTF-8 (U+06xx block).
    const longArabic = 'م'.repeat(80); // 160 bytes
    const outAr = sanitizeFilename(`${longArabic}.mp4`);
    expect([...outAr].length).toBeLessThanOrEqual(60 + 4); // 120/2 + '.mp4'
  });

  it('mixed-script names pass through untouched when already safe', () => {
    const mixed = `VID_2026${ARABIC_INDIC_DIGITS}_مباراة.mp4`;
    expect(sanitizeFilename(mixed)).toBe(mixed);
  });
});

describe('normalizeSearchText — folding, digits, idempotence', () => {
  it('strips tashkeel and tatweel, folds letter forms, lowercases Latin', () => {
    expect(normalizeSearchText(`فِيْلْم`)).toBe('فيلم');
    expect(normalizeSearchText(`فيـــديو`)).toBe('فيديو');
    expect(normalizeSearchText('أحمد')).toBe('احمد');
    expect(normalizeSearchText('مدرسة')).toBe('مدرسه'); // ة → ه
    expect(normalizeSearchText('MiXeD')).toBe('mixed');
  });

  it('folds Arabic-Indic and Persian digits to ASCII', () => {
    expect(normalizeSearchText(ARABIC_INDIC_DIGITS)).toBe('123');
    expect(normalizeSearchText(PERSIAN_DIGITS)).toBe('45');
  });

  it('collapses whitespace runs and trims', () => {
    expect(normalizeSearchText('  a   b  ')).toBe('a b');
  });

  it('is idempotent on adversarial inputs (randomized)', () => {
    const alphabet = [
      'ا', 'أ', 'إ', 'آ', 'ٱ', 'ة', 'ه', 'ى', 'ي', 'ؤ', 'و', 'ئ',
      'ف', 'ي', 'ل', 'م', TASHKEEL, TATWEEL, 'A', 'z', '9',
      ARABIC_INDIC_DIGITS[0], PERSIAN_DIGITS[0], ' ', '_', '.', EMOJI, ZWJ, RLM,
    ];
    let seed = 20261121;
    const rand = (n: number): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    for (let iter = 0; iter < 300; iter += 1) {
      let input = '';
      const len = 1 + rand(18);
      for (let i = 0; i < len; i += 1) {
        input += alphabet[rand(alphabet.length)];
      }
      const once = normalizeSearchText(input);
      expect(normalizeSearchText(once)).toBe(once);
    }
  });

  it('does NOT strip ZWJ or bidi controls today (documented behavior)', () => {
    // ZWJ joins what would be one visual word; without stripping, a query
    // typed without the joiner does not substring-match a joined haystack.
    expect(normalizeSearchText(`في${ZWJ}ديو`)).toBe(`في${ZWJ}ديو`);
    expect(matchesQuery(`في${ZWJ}ديو.mp4`, 'فيديو')).toBe(false);
    // RLM survives too — but it is invisible, so both sides carrying it match.
    expect(matchesQuery(`${RLM}تقرير.pdf`, `${RLM}تقرير`)).toBe(true);
  });
});

describe('matchesQuery — symmetry and tolerance boundaries', () => {
  it('empty or whitespace-only query matches nothing (search is opt-in)', () => {
    expect(matchesQuery('anything.mp4', '')).toBe(false);
    expect(matchesQuery('anything.mp4', '   ')).toBe(false);
  });

  it('a folded query matches an unfolded haystack and vice versa', () => {
    expect(matchesQuery('فِيْلْم.mp4', 'فيلم')).toBe(true);
    expect(matchesQuery('فيلم.mp4', 'فِيْلْم')).toBe(true);
    expect(matchesQuery('مدرسة.mp4', 'مدرسه')).toBe(true);
  });

  it('typo budget: 1 edit at 4+ letters, 2 at 7+, 0 below 4', () => {
    expect(matchesQuery('مباراة.mp4', 'مباراه')).toBe(true); // ة/ه fold = exact
    expect(matchesQuery('picture.mp4', 'pictre')).toBe(true); // 6 letters, 1 deletion
    expect(matchesQuery('picture.mp4', 'picte')).toBe(false); // 2 edits, over budget
    expect(matchesQuery('download.mp4', 'downlods')).toBe(true); // 8 letters, 2 edits
    expect(matchesQuery('download.mp4', 'downos')).toBe(false); // 3 edits, over budget
    expect(matchesQuery('clip.mp4', 'clp')).toBe(false); // 3-letter word stays exact
  });

  it('multi-word queries: every word must hit (word-level fallback)', () => {
    expect(matchesQuery('VID_2026_مباراة_الأهلي.mp4', 'مباراه اهلي')).toBe(true);
    expect(matchesQuery('VID_2026_مباراة_الأهلي.mp4', 'مباراه الزمالك')).toBe(false);
  });
});

describe('tokenizeName — noise and shape', () => {
  it('drops camera/file noise, pure numbers, and out-of-band lengths', () => {
    const tokens = tokenizeName('VID_2026_مباراة_copy.mp4');
    expect(tokens).toContain('مباراه'); // folded
    expect(tokens).not.toContain('vid');
    expect(tokens).not.toContain('2026');
    expect(tokens).not.toContain('copy');
    expect(tokens).not.toContain('mp4');
  });

  it('never emits an empty token', () => {
    for (const probe of ['', ' ', '___', '...mp4', '12345']) {
      for (const token of tokenizeName(probe)) {
        expect(token.length).toBeGreaterThan(0);
      }
    }
  });
});

describe('displayVideoName — extension stripping stays conservative', () => {
  it('strips only known media extensions', () => {
    expect(displayVideoName('clip.mp4')).toBe('clip');
    expect(displayVideoName('clip.MOV')).toBe('clip');
    expect(displayVideoName('clip.template')).toBe('clip.template');
    expect(displayVideoName('.hidden')).toBe('.hidden');
    expect(displayVideoName('noext')).toBe('noext');
    expect(displayVideoName('trailing.')).toBe('trailing.');
  });

  it('keeps Arabic names with dots intact unless the tail is a media ext', () => {
    expect(displayVideoName('مباراة.الأهلي.mp4')).toBe('مباراة.الأهلي');
    expect(displayVideoName('مباراة.17.11.2026')).toBe('مباراة.17.11.2026');
  });
});
