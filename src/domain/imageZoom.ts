/**
 * Photo-viewer zoom math (v5.7 — «تكبير الصور») — PURE logic, unit-tested.
 *
 * The viewer transforms the photo with RN's
 *   [{ translateX }, { translateY }, { scale }]
 * which scales around the view's CENTRE and then translates, so a content
 * point p lands on the screen at
 *   screen(p) = centre + s·(p − centre) + t = s·p + u,   u = t − (s−1)·centre
 * The helpers below do the anchoring math in the origin form (u), where
 * "the content point under the finger stays under the finger" is a one-liner,
 * then convert back to the RN translation (t). The [1, 4] range and the
 * edge clamps mirror aspectFit (the video surface's rules).
 */

import { clampTranslation, clampZoom } from './aspectFit';

/** Double tap toggles between 1x and this target (anchored at the tap point). */
export const DOUBLE_TAP_ZOOM = 2.5;

/** Anything at or below this reads as "not zoomed" (float noise guard). */
export const ZOOMED_ABOVE = 1.01;

export type ZoomPan = {
  zoom: number;
  x: number;
  y: number;
};

export type ViewSize = {
  width: number;
  height: number;
};

export function isZoomed(value: ZoomPan): boolean {
  return value.zoom > ZOOMED_ABOVE;
}

/** Clamp a zoom+pan pair so a scaled photo never shows empty edges. */
export function clampZoomPan(value: ZoomPan, view: ViewSize): ZoomPan {
  const zoom = clampZoom(value.zoom);
  if (zoom <= 1) {
    return { zoom: 1, x: 0, y: 0 };
  }
  const limitX = ((zoom - 1) * view.width) / 2;
  const limitY = ((zoom - 1) * view.height) / 2;
  return {
    zoom,
    x: clampTranslation(value.x, limitX),
    y: clampTranslation(value.y, limitY),
  };
}

/** RN translation (t) -> origin-form translation (u = t − (s−1)·centre). */
function toOrigin(value: ZoomPan, view: ViewSize): { ux: number; uy: number } {
  return {
    ux: value.x - (value.zoom - 1) * (view.width / 2),
    uy: value.y - (value.zoom - 1) * (view.height / 2),
  };
}

/** Origin-form (u, s) -> RN translation (t = u + (s−1)·centre), clamped. */
function fromOrigin(
  zoom: number,
  ux: number,
  uy: number,
  view: ViewSize,
): ZoomPan {
  return clampZoomPan(
    {
      zoom,
      x: ux + (zoom - 1) * (view.width / 2),
      y: uy + (zoom - 1) * (view.height / 2),
    },
    view,
  );
}

/**
 * One pinch step. `base` is the transform captured when the gesture (re)based,
 * `scale` the pinch's cumulative scale since then, `focalStart` where the
 * fingers were at that moment and `focalNow` where they are now — both in
 * view coordinates.
 *
 * Origin form: screen = s·p + u  =>  u' = focalNow − (s'/s)·(focalStart − u)
 *                                        s' = s·scale
 */
export function pinchZoom(
  base: ZoomPan,
  scale: number,
  focalStartX: number,
  focalStartY: number,
  focalNowX: number,
  focalNowY: number,
  view: ViewSize,
): ZoomPan {
  if (!Number.isFinite(scale) || scale <= 0 || base.zoom <= 0) {
    return clampZoomPan(base, view);
  }
  const { ux, uy } = toOrigin(base, view);
  const zoom = clampZoom(base.zoom * scale);
  const ratio = zoom / base.zoom;
  return fromOrigin(
    zoom,
    focalNowX - ratio * (focalStartX - ux),
    focalNowY - ratio * (focalStartY - uy),
    view,
  );
}

/**
 * Double tap: reset when zoomed, otherwise zoom in around the tapped point
 * so the tapped detail lands under the finger.
 */
export function doubleTapZoom(
  base: ZoomPan,
  tapX: number,
  tapY: number,
  view: ViewSize,
): ZoomPan {
  if (isZoomed(base)) {
    return { zoom: 1, x: 0, y: 0 };
  }
  const { ux, uy } = toOrigin(base, view);
  const zoom = clampZoom(base.zoom * DOUBLE_TAP_ZOOM);
  const ratio = zoom / base.zoom;
  return fromOrigin(
    zoom,
    tapX - ratio * (tapX - ux),
    tapY - ratio * (tapY - uy),
    view,
  );
}

/** One pan step while zoomed: drag from the base transform, edge-clamped. */
export function panZoom(
  base: ZoomPan,
  dx: number,
  dy: number,
  view: ViewSize,
): ZoomPan {
  if (!isZoomed(base)) {
    return base;
  }
  return clampZoomPan({ zoom: base.zoom, x: base.x + dx, y: base.y + dy }, view);
}
