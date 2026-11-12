import {
  DOUBLE_TAP_ZOOM,
  clampZoomPan,
  doubleTapZoom,
  isZoomed,
  panZoom,
  pinchZoom,
  type ViewSize,
  type ZoomPan,
} from '../domain/imageZoom';

/**
 * v5.7 — «تكبير الصور»: the pure math behind the vault photo viewer's
 * pinch / pan / double-tap. The invariants that matter on device:
 * - the content point under the finger STAYS under the finger,
 * - a zoomed photo never reveals empty edges (translations are clamped),
 * - collapsing below 1x lands exactly on 1x with no translation,
 * - the zoom range is [1, 4] (shared with the video surface).
 */

const VIEW: ViewSize = { width: 400, height: 800 };
const ONE: ZoomPan = { zoom: 1, x: 0, y: 0 };

describe('clampZoomPan', () => {
  it('collapses anything at or below 1x to the identity transform', () => {
    expect(clampZoomPan({ zoom: 0.5, x: 120, y: -80 }, VIEW)).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(clampZoomPan({ zoom: 1, x: 40, y: 40 }, VIEW)).toEqual({ zoom: 1, x: 0, y: 0 });
  });

  it('caps the zoom at 4x', () => {
    expect(clampZoomPan({ zoom: 9, x: 0, y: 0 }, VIEW).zoom).toBe(4);
  });

  it('clamps translations to ((zoom-1)*dimension)/2 per axis', () => {
    const clamped = clampZoomPan({ zoom: 2, x: 10_000, y: -10_000 }, VIEW);
    expect(clamped).toEqual({ zoom: 2, x: 200, y: -400 });
  });

  it('keeps in-range values untouched', () => {
    const value = { zoom: 3, x: -100, y: 200 };
    expect(clampZoomPan(value, VIEW)).toEqual(value);
  });
});

describe('pinchZoom', () => {
  it('anchors the focal point: the content under the finger stays there', () => {
    // Fingers start at the exact centre and do not move: zooming in must
    // keep the centre centred (no drift).
    const out = pinchZoom(ONE, 2, 200, 400, 200, 400, VIEW);
    expect(out).toEqual({ zoom: 2, x: 0, y: 0 });
  });

  it('follows a moving focal point', () => {
    // Fingers start at (200,400) and end at (250,450) while doubling the
    // zoom: the content point p under (200,400) must land on (250,450).
    // RN scales around the centre (200,400), so the needed translation is
    // exactly the drag delta (50,50).
    const out = pinchZoom(ONE, 2, 200, 400, 250, 450, VIEW);
    expect(out).toEqual({ zoom: 2, x: 50, y: 50 });
  });

  it('builds on a zoomed base (second pinch in the same gesture)', () => {
    const base = { zoom: 2, x: 100, y: -100 };
    const out = pinchZoom(base, 1.5, 300, 300, 300, 300, VIEW);
    expect(out.zoom).toBe(3);
    expect(out.x).toBe(100);
    expect(out.y).toBe(-100);
  });

  it('clamps the result of a huge pinch into the view bounds', () => {
    // Fingers drag from the top-left corner to the bottom-right while
    // zooming 4x: the unclamped translation points past the left/top edge
    // fill, so the clamp pins the LEFT edge (positive limit).
    const out = pinchZoom(ONE, 4, 0, 0, 400, 800, VIEW);
    expect(out.zoom).toBe(4);
    const limitX = ((4 - 1) * 400) / 2;
    const limitY = ((4 - 1) * 800) / 2;
    expect(out.x).toBe(limitX);
    expect(out.y).toBe(limitY);
  });

  it('ignores non-finite / non-positive scales', () => {
    expect(pinchZoom(ONE, Number.NaN, 100, 100, 100, 100, VIEW)).toEqual(ONE);
    expect(pinchZoom(ONE, 0, 100, 100, 100, 100, VIEW)).toEqual(ONE);
  });
});

describe('doubleTapZoom', () => {
  it('zooms to the toggle target anchored at the tap point', () => {
    const out = doubleTapZoom(ONE, 200, 400, VIEW);
    expect(out.zoom).toBe(DOUBLE_TAP_ZOOM);
    expect(out.x).toBe(0);
    expect(out.y).toBe(0);
  });

  it('keeps the tapped corner under the finger', () => {
    // Tap the top-left corner of the view: that content point must stay
    // there after the zoom — the translation lands exactly ON the clamp
    // bound (left edge pinned to the screen's left edge).
    const out = doubleTapZoom(ONE, 0, 0, VIEW);
    expect(out.zoom).toBe(DOUBLE_TAP_ZOOM);
    expect(out.x).toBe((DOUBLE_TAP_ZOOM - 1) * (VIEW.width / 2));
    expect(out.y).toBe((DOUBLE_TAP_ZOOM - 1) * (VIEW.height / 2));
  });

  it('resets to the identity when already zoomed', () => {
    const zoomed = { zoom: 3.7, x: -140, y: 260 };
    expect(doubleTapZoom(zoomed, 200, 400, VIEW)).toEqual(ONE);
  });

  it('clamps an off-photo tap into the view bounds', () => {
    const out = doubleTapZoom(ONE, 400, 800, VIEW);
    expect(out.zoom).toBe(DOUBLE_TAP_ZOOM);
    const limitX = ((DOUBLE_TAP_ZOOM - 1) * 400) / 2;
    const limitY = ((DOUBLE_TAP_ZOOM - 1) * 800) / 2;
    expect(Math.abs(out.x)).toBeLessThanOrEqual(limitX + 1e-9);
    expect(Math.abs(out.y)).toBeLessThanOrEqual(limitY + 1e-9);
  });
});

describe('panZoom', () => {
  it('is a no-op when not zoomed', () => {
    expect(panZoom(ONE, 200, 200, VIEW)).toBe(ONE);
  });

  it('drags from the base transform and clamps to the edges', () => {
    const base = { zoom: 2, x: 0, y: 0 };
    expect(panZoom(base, 50, -80, VIEW)).toEqual({ zoom: 2, x: 50, y: -80 });
    expect(panZoom(base, 5000, 5000, VIEW)).toEqual({ zoom: 2, x: 200, y: 400 });
  });
});

describe('isZoomed', () => {
  it('treats 1.01 and below as not zoomed (float-noise guard)', () => {
    expect(isZoomed(ONE)).toBe(false);
    expect(isZoomed({ zoom: 1.01, x: 0, y: 0 })).toBe(false);
    expect(isZoomed({ zoom: 1.02, x: 0, y: 0 })).toBe(true);
    expect(isZoomed({ zoom: 4, x: 0, y: 0 })).toBe(true);
  });
});
