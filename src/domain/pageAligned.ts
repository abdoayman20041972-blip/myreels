/** 8.0.0 — a drag has ended on a page boundary (nothing left to settle):
 * the outgoing audio mute from the drag start can be undone. */
export function isPageAligned(offsetY: number, pageHeight: number): boolean {
  return pageHeight > 0 && Math.abs(offsetY / pageHeight - Math.round(offsetY / pageHeight)) < 0.001;
}

/** 8.1.3 — how far (as a fraction of one page) a drag must travel from the
 * page it started on before the swipe counts as a commitment to change
 * video. Below it the sound keeps playing. */
export const SWIPE_COMMIT_FRACTION = 0.25;
/** While the finger is still down, coming back under this fraction takes the
 * commitment back (hysteresis: no flicker around the commit line). */
export const SWIPE_RELEASE_FRACTION = 0.1;

/** Distance travelled from the start page, as a fraction of one page height. */
export function swipeProgress(offsetY: number, startPage: number, pageHeight: number): number {
  if (!(pageHeight > 0)) {
    return 0;
  }
  return Math.abs(offsetY - startPage * pageHeight) / pageHeight;
}
