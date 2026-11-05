/**
 * Aspect/resize + zoom decisions (plan 5.11) — PURE logic.
 */

type ResizeMode = 'cover' | 'contain';

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

/** Applies rotation metadata (90/270 swaps width/height). */
export function applyRotation(
  width: number,
  height: number,
  rotationDegrees: number,
): { width: number; height: number } {
  const r = ((rotationDegrees % 360) + 360) % 360;
  if (r === 90 || r === 270) {
    return { width: height, height: width };
  }
  return { width, height };
}

/**
 * Portrait-ish video (aspect within 15% of the container) -> cover.
 * Otherwise contain on black.
 */
export function decideResizeMode(
  videoWidth: number,
  videoHeight: number,
  containerWidth: number,
  containerHeight: number,
  rotationDegrees = 0,
): ResizeMode {
  const size = applyRotation(videoWidth, videoHeight, rotationDegrees);
  if (size.width <= 0 || size.height <= 0 || containerWidth <= 0 || containerHeight <= 0) {
    return 'cover';
  }
  const videoAspect = size.width / size.height;
  const containerAspect = containerWidth / containerHeight;
  const tolerance = 0.15 * containerAspect;
  if (Math.abs(videoAspect - containerAspect) <= tolerance) {
    return 'cover';
  }
  return 'contain';
}

/** Clamp zoom to [1, 4]. */
export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom) || zoom < MIN_ZOOM) {
    return MIN_ZOOM;
  }
  return Math.min(MAX_ZOOM, zoom);
}

/**
 * Clamp a translation so the scaled video never shows empty edges.
 * limit is computed per axis: ((zoom - 1) * dimension) / 2.
 */
export function clampTranslation(value: number, limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) {
    return 0;
  }
  return Math.max(-limit, Math.min(limit, value));
}
