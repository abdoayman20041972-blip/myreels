/**
 * Library search matching (Phase 5) — PURE logic.
 *
 * Filenames in a gallery are messy: mixed Arabic/English, occasional
 * tashkeel from OTT downloads, tatweel used for justification, ALL CAPS
 * camera prefixes ("VID_20260101_..."), and stray whitespace. A literal
 * substring match would miss obvious hits, so both sides are normalized
 * first:
 *  - Unicode NFKC folding (turns presentation forms into base letters,
 *    fullwidth digits into ASCII, etc.),
 *  - Arabic tashkeel (U+064B–U+065F, U+0670) stripped — «فِيلْم» must
 *    match «فيلم»,
 *  - tatweel (U+0640) stripped — «فيـــديو» must match «فيديو»,
 *  - Arabic LETTER-FORM folding (v6.8.1): the keyboard variants of one
 *    letter collapse — أ/إ/آ/ٱ → ا, ى → ي, ة → ه, ؤ → و, ئ → ي — so
 *    «أحمد» matches «احمد» and «مدرسة» matches «مدرسه»,
 *  - Arabic-Indic and Persian digits → ASCII (٠-٩ / ۰-۹ → 0-9),
 *  - lowercased for Latin (Arabic has no case),
 *  - whitespace collapsed and trimmed — double spaces from renames must
 *    not break a match.
 *
 * The query itself goes through the same normalization, so the comparison
 * is symmetric.
 *
 * v6.8.1 — TYPO TOLERANCE: when the direct substring match fails, each
 * query WORD of 4+ letters may fuzzy-match a filename word within
 * Levenshtein distance 1 (2 for words of 7+ letters); shorter words stay
 * exact. To keep this fast on a large library the normalized haystacks
 * and the extracted tokens are CACHED by their source strings, so a
 * keystroke never re-normalizes (nor re-tokenizes) the whole library.
 */

const TASHKEEL = /[\u064B-\u065F\u0670]/g;
const TATWEEL = /\u0640/g;
const WHITESPACE_RUN = /\s+/g;
/** Anything that is not a letter or a digit splits words (both scripts). */
const WORD_SPLIT = /[^\p{L}\p{N}]+/u;

/** v6.8.1 — letter-form folding table (keyboard variants of one letter). */
const LETTER_FOLD: Record<string, string> = {
  '\u0622': '\u0627', // آ → ا
  '\u0623': '\u0627', // أ → ا
  '\u0624': '\u0648', // ؤ → و
  '\u0625': '\u0627', // إ → ا
  '\u0626': '\u064A', // ئ → ي
  '\u0629': '\u0647', // ة → ه
  '\u0649': '\u064A', // ى → ي
  '\u0671': '\u0627', // ٱ → ا
};
const FOLDABLE_LETTERS = /[\u0622-\u0626\u0629\u0649\u0671]/g;

/** Arabic-Indic (٠-٩) and Persian/Extended (۰-۹) digits → ASCII. */
const EASTERN_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g;
function toAsciiDigit(ch: string): string {
  const code = ch.charCodeAt(0);
  return String(code - (code <= 0x0669 ? 0x0660 : 0x06f0));
}

/** Normalize one side (query or filename) for comparison. */
export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFKC')
    .replace(TASHKEEL, '')
    .replace(TATWEEL, '')
    .replace(FOLDABLE_LETTERS, (ch) => LETTER_FOLD[ch] ?? ch)
    .replace(EASTERN_DIGITS, toAsciiDigit)
    .toLowerCase()
    .replace(WHITESPACE_RUN, ' ')
    .trim();
}

/* ── v6.8.1 — NORMALIZATION/TOKEN CACHES ──────────────────────────────
 *
 * The library holds thousands of stable filenames but the query changes
 * every keystroke. Both the normalized text and the extracted tokens are
 * memoized per source string (bounded; a full clear when over budget —
 * filenames rarely churn, and one rebuild pass is cheap).
 */
const CACHE_MAX = 6000;
const normalizeCache = new Map<string, string>();

function cachedNormalize(input: string): string {
  const hit = normalizeCache.get(input);
  if (hit !== undefined) {
    return hit;
  }
  const normalized = normalizeSearchText(input);
  if (normalizeCache.size >= CACHE_MAX) {
    normalizeCache.clear();
  }
  normalizeCache.set(input, normalized);
  return normalized;
}

/** Levenshtein distance ≤ max? (bounded DP with an early row bail) */
function withinEditDistance(a: string, b: string, max: number): boolean {
  if (a === b) {
    return true;
  }
  if (Math.abs(a.length - b.length) > max) {
    return false;
  }
  const m = a.length;
  const n = b.length;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) {
    prev[j] = j;
  }
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= n; j += 1) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) {
        rowMin = curr[j];
      }
    }
    if (rowMin > max) {
      return false; // this row can only grow — bail early
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }
  return prev[n] <= max;
}

/** Allowed typo budget for a query word: 1 at 4+ letters, 2 at 7+. */
function allowedEditDistance(wordLength: number): number {
  if (wordLength >= 7) {
    return 2;
  }
  if (wordLength >= 4) {
    return 1;
  }
  return 0;
}

/**
 * Does a filename match a raw query? An empty or whitespace-only query
 * matches nothing (search is opt-in: the folder grid is the default view).
 *
 * v6.8.1 — the fallback pass: if the whole query is not a contiguous
 * substring, every query WORD must still be found — short words as exact
 * substrings, 4+ letter words optionally within the Levenshtein budget
 * against a single filename word.
 */
export function matchesQuery(filename: string, rawQuery: string): boolean {
  const query = normalizeSearchText(rawQuery);
  if (!query) {
    return false;
  }
  const haystack = cachedNormalize(filename);
  if (haystack.includes(query)) {
    return true;
  }
  const queryWords = query.split(WORD_SPLIT).filter((w) => w.length > 0);
  if (queryWords.length === 0) {
    return false;
  }
  const haystackWords = haystack.split(WORD_SPLIT).filter((w) => w.length > 0);
  return queryWords.every((word) => {
    if (haystack.includes(word)) {
      return true;
    }
    const max = allowedEditDistance(word.length);
    if (max === 0) {
      return false;
    }
    return haystackWords.some((candidate) => withinEditDistance(word, candidate, max));
  });
}

/* ── v6.5 — SEARCH SUGGESTIONS + HASHTAG CHIPS (PURE) ──────────────────
 *
 * The user asked for three things under the main search bar:
 *  1. while typing: suggestion chips whose names MATCH the typed letters,
 *  2. while idle: a natural "hashtag" row — the most-repeated names, or the
 *     last searches,
 *  3. all of it hideable from settings.
 *
 * A "name" here is a TOKEN of a video's display name: the interesting words
 * of «VID_2024_مباراة_الأهلي_مباراة.mp4» are مباراة and الأهلي. Tokens are
 * extracted with the same normalization as matching, stripped of camera/file
 * noise, ranked by frequency, and prefix-matched against the live query.
 * v6.8.1 — the same typo tolerance backs the suggestions: a token that is
 * not a prefix/contains hit can still surface within the word's edit
 * budget, ranked AFTER the direct hits.
 */

/** Token noise: camera prefixes, file/image extensions, filler words.
 *  v6.8.1 — folded through normalizeSearchText so noise entries match the
 *  folded token space (ة→ه etc.). */
const NOISE_TOKENS = new Set(
  [
    'vid', 'video', 'videos', 'img', 'image', 'images', 'dcim', 'camera', 'copy',
    'mp4', 'mkv', 'avi', 'mov', 'webm', '3gp', 'wmv', 'm4v', 'ts',
    'jpg', 'jpeg', 'png', 'webp', 'heic', 'gif', 'bmp', 'ttml',
    'final', 'edit', 'save',
    'فيديو', 'فيديوهات', 'صورة', 'صور', 'نسخة', 'نهائي', 'مونتاج',
  ].map((w) => normalizeSearchText(w)),
);

const tokenCache = new Map<string, string[]>();

/** Splits a display name into interesting, normalized name tokens. */
export function tokenizeName(name: string): string[] {
  const hit = tokenCache.get(name);
  if (hit !== undefined) {
    return hit;
  }
  const tokens = computeTokens(name);
  if (tokenCache.size >= CACHE_MAX) {
    tokenCache.clear();
  }
  tokenCache.set(name, tokens);
  return tokens;
}

function computeTokens(name: string): string[] {
  const normalized = normalizeSearchText(name);
  if (!normalized) {
    return [];
  }
  // Separate on anything that is not a letter or a digit (covers _, -, .,
  // spaces, brackets) — Arabic and Latin alike.
  const rawTokens = normalized.split(WORD_SPLIT);
  const out: string[] = [];
  for (const token of rawTokens) {
    if (token.length < 2 || token.length > 20) {
      continue;
    }
    if (NOISE_TOKENS.has(token)) {
      continue;
    }
    if (/^\d+$/.test(token)) {
      continue; // pure numbers (dates, counters) are not useful names
    }
    out.push(token);
  }
  return out;
}

/** Token → how many DIFFERENT videos carry it (cap 1 per video). */
function tokenFrequencies(names: readonly string[]): Map<string, number> {
  const freq = new Map<string, number>();
  for (const name of names) {
    const seen = new Set<string>();
    for (const token of tokenizeName(name)) {
      if (seen.has(token)) {
        continue; // «مباراة مباراة» counts once for this video
      }
      seen.add(token);
      freq.set(token, (freq.get(token) ?? 0) + 1);
    }
  }
  return freq;
}

/** Sort helper: frequency desc, then Arabic-locale alphabetical (stable). */
function byFrequencyThenAlpha(
  a: [string, number],
  b: [string, number],
): number {
  if (b[1] !== a[1]) {
    return b[1] - a[1];
  }
  return a[0].localeCompare(b[0], 'ar');
}

/** v6.8.1 — the fuzzy fallback for suggestions: every query word must hit
 *  the token (substring OR within the word's edit budget). */
function tokenFuzzyMatches(token: string, queryWords: readonly string[]): boolean {
  return queryWords.every((word) => {
    if (token.includes(word)) {
      return true;
    }
    const max = allowedEditDistance(word.length);
    return max > 0 && withinEditDistance(word, token, max);
  });
}

/**
 * While typing: the tokens whose text matches the typed letters (prefix
 * first, then contains, then v6.8.1 fuzzy), ranked by frequency. Empty
 * query → empty list.
 */
export function suggestTokens(
  query: string,
  names: readonly string[],
  limit = 8,
): string[] {
  const q = normalizeSearchText(query);
  if (!q) {
    return [];
  }
  const queryWords = q.split(WORD_SPLIT).filter((w) => w.length > 0);
  if (queryWords.length === 0) {
    return [];
  }
  const freq = tokenFrequencies(names);
  const prefix: [string, number][] = [];
  const contains: [string, number][] = [];
  const fuzzy: [string, number][] = [];
  for (const [token, count] of freq) {
    if (token.startsWith(q)) {
      prefix.push([token, count]);
    } else if (token.includes(q)) {
      contains.push([token, count]);
    } else if (tokenFuzzyMatches(token, queryWords)) {
      fuzzy.push([token, count]);
    }
  }
  prefix.sort(byFrequencyThenAlpha);
  contains.sort(byFrequencyThenAlpha);
  fuzzy.sort(byFrequencyThenAlpha);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const [token] of [...prefix, ...contains, ...fuzzy]) {
    if (seen.has(token)) {
      continue;
    }
    seen.add(token);
    out.push(token);
    if (out.length >= limit) {
      break;
    }
  }
  return out;
}

/**
 * While idle: the "hashtag" row — the MOST-REPEATED names across the
 * library (frequency desc, then Arabic alphabetical).
 */
export function topNameTokens(names: readonly string[], limit = 8): string[] {
  return [...tokenFrequencies(names).entries()]
    .sort(byFrequencyThenAlpha)
    .slice(0, limit)
    .map(([token]) => token);
}

/**
 * The idle row's final content: recent searches FIRST (newest first), then
 * the top names, deduped by normalized text, capped together.
 */
export function hashtagRow(
  recent: readonly string[],
  names: readonly string[],
  limit = 12,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (value: string): void => {
    const key = normalizeSearchText(value);
    if (!key || seen.has(key)) {
      return;
    }
    seen.add(key);
    out.push(value);
  };
  for (const entry of recent) {
    push(entry);
  }
  for (const token of topNameTokens(names, limit)) {
    if (out.length >= limit) {
      break;
    }
    push(token);
  }
  return out.slice(0, limit);
}
