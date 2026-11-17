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
 *  - lowercased for Latin (Arabic has no case),
 *  - whitespace collapsed and trimmed — double spaces from renames must
 *    not break a match.
 *
 * The query itself goes through the same normalization, so the comparison
 * is symmetric.
 */

const TASHKEEL = /[\u064B-\u065F\u0670]/g;
const TATWEEL = /\u0640/g;
const WHITESPACE_RUN = /\s+/g;

/** Normalize one side (query or filename) for comparison. */
export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFKC')
    .replace(TASHKEEL, '')
    .replace(TATWEEL, '')
    .toLowerCase()
    .replace(WHITESPACE_RUN, ' ')
    .trim();
}

/**
 * Does a filename match a raw query? An empty or whitespace-only query
 * matches nothing (search is opt-in: the folder grid is the default view).
 */
export function matchesQuery(filename: string, rawQuery: string): boolean {
  const query = normalizeSearchText(rawQuery);
  if (!query) {
    return false;
  }
  return normalizeSearchText(filename).includes(query);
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
 */

/** Token noise: camera prefixes, file/image extensions, filler words. */
const NOISE_TOKENS = new Set([
  'vid', 'video', 'videos', 'img', 'image', 'images', 'dcim', 'camera', 'copy',
  'mp4', 'mkv', 'avi', 'mov', 'webm', '3gp', 'wmv', 'm4v', 'ts',
  'jpg', 'jpeg', 'png', 'webp', 'heic', 'gif', 'bmp', 'ttml',
  'final', 'edit', 'save',
  'فيديو', 'فيديوهات', 'صورة', 'صور', 'نسخة', 'نهائي', 'مونتاج',
]);

/** Splits a display name into interesting, normalized name tokens. */
export function tokenizeName(name: string): string[] {
  const normalized = normalizeSearchText(name);
  if (!normalized) {
    return [];
  }
  // Separate on anything that is not a letter or a digit (covers _, -, .,
  // spaces, brackets) — Arabic and Latin alike.
  const rawTokens = normalized.split(/[^\p{L}\p{N}]+/u);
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

/**
 * While typing: the tokens whose text matches the typed letters (prefix
 * first, then contains), ranked by frequency. Empty query → empty list.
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
  const freq = tokenFrequencies(names);
  const prefix: [string, number][] = [];
  const contains: [string, number][] = [];
  for (const [token, count] of freq) {
    if (token.startsWith(q)) {
      prefix.push([token, count]);
    } else if (token.includes(q)) {
      contains.push([token, count]);
    }
  }
  prefix.sort(byFrequencyThenAlpha);
  contains.sort(byFrequencyThenAlpha);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const [token] of [...prefix, ...contains]) {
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
