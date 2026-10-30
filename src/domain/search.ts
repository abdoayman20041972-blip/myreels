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
