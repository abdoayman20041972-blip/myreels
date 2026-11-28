/** 8.0.0 — a drag has ended on a page boundary (nothing left to settle):
 * the outgoing audio mute from the drag start can be undone. */
export function isPageAligned(offsetY: number, pageHeight: number): boolean {
  return pageHeight > 0 && Math.abs(offsetY / pageHeight - Math.round(offsetY / pageHeight)) < 0.001;
}
