/**
 * v6.1 — deterministic photo-pager math (PURE).
 *
 * Why: Android's native `pagingEnabled` ScrollView lets a fast fling cross
 * SEVERAL pages in one gesture — the user reported exactly that («يعدي
 * الصورة اللي جنبها»). The custom pager this module powers guarantees:
 *
 *   1. ONE swipe = AT MOST ONE page, in the direction of the swipe.
 *   2. The strip never advances past the first/last photo (no wrap) — a
 *      swipe at an edge just springs back.
 *   3. A swipe is "committed" only when it passed a distance threshold
 *      (25% of the page) OR had enough velocity — tiny accidental drags
 *      and vertical-ish drags cancel.
 *
 * v6.4 — RTL PAGING (user request: «أريد جعل السحب ناحية اليمين لا
 * اليسار»). With rtl=true the directions flip to the Arabic reading order:
 * the FIRST photo sits on the RIGHT, the next one to its LEFT, so dragging
 * RIGHT (positive dx) advances to the NEXT photo. The strip layout mirrors
 * accordingly: logical index i lives at physical x = (count-1-i) * width.
 */

/** How far (fraction of page width) a drag must travel to commit. */
export const PAGE_COMMIT_RATIO = 0.25;

/** |velocity| (px/s) above which even a short flick commits. */
export const PAGE_FLING_VELOCITY = 550;

/** Beyond-the-edge drags are damped by this factor (rubber-band feel). */
const PAGE_EDGE_DAMP = 0.32;

export type PagerDecision = {
  /** The page the strip should settle on (already clamped to the data). */
  target: number;
  /** True when the decision actually moved to a NEIGHBOR page. */
  changed: boolean;
};

/**
 * Decide the settle page after a horizontal drag on the pager.
 *
 * The VaultScreen pager INLINES this math inside its UI-thread worklets (an
 * imported plain function called from a worklet callback is a Remote
 * Function — react-native-worklets throws on the call in release builds,
 * the fatal "app closes on every swipe" crash of v6.1). This pure version
 * stays the SOURCE OF TRUTH: the worklet copy is kept in sync by the unit
 * tests below and reviewed together with it.
 *
 * @param index  the page the strip is currently resting on
 * @param dx     the pan gesture's total translationX (drag right = positive)
 * @param vx     the pan gesture's velocityX (px/s, sign matches direction)
 * @param width  the pager page width in px
 * @param count  number of pages (photos); <= 1 means "nothing to flip"
 * @param rtl    v6.4 — RTL reading order: drag RIGHT advances (Arabic-first
 *               layout; the default false keeps the LTR media convention).
 */
export function pagerTarget(
  index: number,
  dx: number,
  vx: number,
  width: number,
  count: number,
  rtl = false,
): PagerDecision {
  if (count <= 1 || width <= 0) {
    return { target: clampIndex(index, count), changed: false };
  }
  const current = clampIndex(index, count);
  // At most ONE step, in the swipe's own direction — never skip a neighbor.
  let step = 0;
  if (rtl) {
    // v6.4 — Arabic reading order: the next photo lives to the LEFT, so the
    // finger drags the strip RIGHTWARD to reveal it.
    if (dx > 0 || vx > PAGE_FLING_VELOCITY) {
      step = 1;
    } else if (dx < 0 || vx < -PAGE_FLING_VELOCITY) {
      step = -1;
    }
  } else {
    if (dx < 0 || vx < -PAGE_FLING_VELOCITY) {
      // Finger moved left → next page (media pagers stay LTR-ordered even in
      // RTL locales, matching the system gallery).
      step = 1;
    } else if (dx > 0 || vx > PAGE_FLING_VELOCITY) {
      step = -1;
    }
  }
  const committed = Math.abs(dx) > width * PAGE_COMMIT_RATIO || Math.abs(vx) > PAGE_FLING_VELOCITY;
  if (!committed || step === 0) {
    return { target: current, changed: false };
  }
  const target = current + step;
  if (target < 0 || target > count - 1) {
    // Swiping past the first/last photo: stay put (spring back).
    return { target: current, changed: false };
  }
  return { target, changed: true };
}

/**
 * v6.4 — the resting strip offset of page `index` for a given layout
 * direction: LTR places page i at x = i*width; RTL mirrors the strip so
 * page i sits at x = (count-1-i)*width (page 0 on the RIGHT edge). The
 * offset is always the NEGATIVE physical position of the visible page.
 */
export function restingOffset(index: number, width: number, count: number, rtl: boolean): number {
  if (width <= 0 || count <= 0) {
    return 0;
  }
  const offset = -physicalSlot(index, count, rtl) * width;
  return offset === 0 ? 0 : offset; // normalize -0 (Object.is treats it apart)
}

/**
 * v6.4 — the physical SLOT of page `index` inside the strip (the caller
 * multiplies by the page width to get `left`). RTL mirrors the order: page 0
 * takes the RIGHTMOST slot, matching the Arabic reading direction.
 */
export function physicalSlot(index: number, count: number, rtl: boolean): number {
  if (count <= 0) {
    return 0;
  }
  const i = clampIndex(index, count);
  return rtl ? count - 1 - i : i;
}

/**
 * Damp a raw strip offset so dragging beyond the first/last page feels like
 * a rubber band instead of an empty void, and clamps it into range when
 * released.
 */
export function dampOffset(raw: number, width: number, count: number): number {
  if (width <= 0 || count <= 0) {
    return 0;
  }
  const max = 0; // resting offset of page 0
  const min = -(count - 1) * width; // resting offset of the last page
  if (raw > max) {
    return max + (raw - max) * PAGE_EDGE_DAMP;
  }
  if (raw < min) {
    return min + (raw - min) * PAGE_EDGE_DAMP;
  }
  return raw;
}

/** Clamp an index into [0, count-1] (or 0 when there is no data). */
export function clampIndex(index: number, count: number): number {
  if (count <= 0) {
    return 0;
  }
  return Math.min(Math.max(0, Math.round(index)), count - 1);
}

/** The neighbor indices worth pre-decrypting for instant flips.
 * v6.2 — ±1 FIRST, then ±2: the immediate neighbors are what the next swipe
 * lands on, so when the (sequential) prefetch is cut short by a fast flip
 * the pages that mattered were already warm. */
export function prefetchIndices(index: number, count: number): number[] {
  if (count <= 1) {
    return [];
  }
  const out: number[] = [];
  for (const i of [index - 1, index + 1, index - 2, index + 2]) {
    if (i >= 0 && i < count && i !== index) {
      out.push(i);
    }
  }
  return out;
}
