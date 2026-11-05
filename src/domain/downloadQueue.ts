/**
 * Pure helpers for the download queue (v5.1).
 *
 * The queue turns "one download at a time" into "paste a batch, share a
 * batch, pick a batch": several items resolve and download concurrently
 * (bounded by MAX_QUEUE_CONCURRENT) and each reports its own progress.
 * Everything here is pure and unit-testable: splitting multi-line input,
 * extracting URLs from arbitrary shared text, detecting cobalt carousel
 * pickers and choosing the best candidate when nobody is there to choose.
 */

import type { VideoCandidate } from './videoUrl';

/** How many queue items may download at the same time. */
export const MAX_QUEUE_CONCURRENT = 2;

/** Where a queue item came from (diagnostics + labels). */
export type QueueSource = 'links' | 'github' | 'share';

/**
 * Splits multi-line textarea input into link lines: trimmed, non-empty,
 * de-duplicated, order preserved. One link per line.
 */
export function splitLinkLines(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

/** Punctuation that rides along with URLs pasted out of chat apps
 * (parentheses are handled separately — balanced wiki-style parens stay). */
const TRAILING_JUNK = /[}\].,;!?…]+$/;

/**
 * Extracts http(s) URLs from arbitrary shared text — a share action often
 * carries "video title\n\nhttps://…?utm=…". De-duplicated, order preserved.
 * Balanced parentheses inside the URL (Wikipedia style) are kept intact;
 * a wrapping "(url)" loses only its outer parens.
 */
export function extractUrls(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const re = /https?:\/\/[^\s<>"']+/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    let url = m[0].replace(TRAILING_JUNK, '');
    const open = (url.match(/\(/g) ?? []).length;
    const close = (url.match(/\)/g) ?? []).length;
    if (close > open) {
      // The share text wrapped the URL in parentheses — drop only the
      // unmatched (wrapper) closing parens, keep the balanced ones.
      url = url.slice(0, url.length - (close - open));
    }
    if (url.length > 'https://'.length && !seen.has(url)) {
      seen.add(url);
      out.push(url);
    }
  }
  return out;
}

/** Matches the numbered carousel labels produced by the cobalt picker mapper. */
const PICKER_LABEL_RE = /^فيديو \d+$/;

/**
 * True when the candidates are the items of a social carousel (Instagram
 * multi-video post) rather than quality variants of ONE video: every label
 * is «فيديو N» and there are at least two. The store splits such a list
 * into separate queue items — the user wants them all.
 */
export function isPickerCarousel(candidates: readonly VideoCandidate[]): boolean {
  return candidates.length > 1 && candidates.every((c) => PICKER_LABEL_RE.test(c.label));
}

/**
 * The candidate a queue item downloads automatically:
 * - quality variants → the tallest one (HLS heights; cobalt asks 1080 anyway)
 * - everything else → the first.
 */
export function pickBestCandidate(candidates: readonly VideoCandidate[]): VideoCandidate {
  let best = candidates[0];
  for (const c of candidates) {
    if ((c.height ?? 0) > (best.height ?? 0)) {
      best = c;
    }
  }
  return best;
}
