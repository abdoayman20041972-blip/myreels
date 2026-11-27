/**
 * Playback power gestures (Phase 6) — PURE logic.
 *
 * Two gestures round out long-video support (Phase 4 made videos resume;
 * these make them NAVIGABLE without aiming at the 3dp progress bar):
 *
 * 1. Press-and-hold = temporary speed boost (YouTube behavior). While the
 *    finger stays down the video plays faster; lifting it restores the
 *    previous rate. The boost is PROPORTIONAL (2x whatever the current
 *    rate is) with a floor of 2x, so a 1.5x lecture surges to 3x and a
 *    0.5x slow-mo clip still doubles to 1x->2x rather than slowing down.
 *
 * 2. Horizontal drag = seek. The whole screen width maps to a time span
 *    proportional to the duration (half the video), clamped to 10s..5min:
 *    a 20s reel gets fine 10s control, a 2h movie gets 5min per full
 *    swipe. Bad/zero duration disables seeking entirely (never trust
 *    missing metadata).
 *
 * Pure functions: no player, no store — fully unit-testable.
 */

/** Hold-boost floor: never slower than this while holding. */
export const HOLD_RATE_MIN = 2;

/** v2.1 — the progress bar and the swipe-seek always run right-to-left
 *  (Arabic UI), independent of the device locale. */
export const PROGRESS_RTL = true;
export const SEEK_RTL = true;

/** Physical x (from the left edge) -> 0..1 progress.
 *  rtl=true: the RIGHT edge is 0 (start of the bar), the LEFT edge is 1. */
export function fractionFromX(x: number, width: number, rtl: boolean = false): number {
  if (!Number.isFinite(x) || !Number.isFinite(width) || width <= 0) {
    return 0;
  }
  const f = Math.min(1, Math.max(0, x / width));
  return rtl ? 1 - f : f;
}

/** The playback rate while the finger stays pressed. */
export function holdRate(currentRate: number): number {
  if (!Number.isFinite(currentRate) || currentRate <= 0) {
    return HOLD_RATE_MIN;
  }
  return Math.max(HOLD_RATE_MIN, currentRate * 2);
}

/** Seek span limits: full screen width maps to this much time. */
export const SEEK_SPAN_MIN_MS = 10_000;
export const SEEK_SPAN_MAX_MS = 300_000;
/** Fraction of the duration a full-width drag covers. */
const SEEK_SPAN_FRACTION = 0.5;

/**
 * How many ms a full-screen-width horizontal drag seeks across, for a
 * video of the given duration. 0 (seeking impossible) for bad metadata.
 */
export function seekSpanMs(durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return 0;
  }
  const proportional = durationMs * SEEK_SPAN_FRACTION;
  return Math.min(SEEK_SPAN_MAX_MS, Math.max(SEEK_SPAN_MIN_MS, proportional));
}

/**
 * The absolute position (ms) a drag lands at: start plus the dragged
 * fraction of the screen width times the span, clamped to the video.
 * Unknown width or span -> the start (no movement).
 *
 * v2.1 — `rtl` inverts the drag direction (Arabic UI): the finger moving
 * toward the physical LEFT (negative translationX) seeks FORWARD. The
 * default (false) keeps the old LTR mapping so existing callers/tests stay
 * valid.
 */
export function seekTargetMs(
  startMs: number,
  translationX: number,
  containerWidth: number,
  durationMs: number,
  spanMs: number,
  rtl: boolean = false,
): number {
  if (!Number.isFinite(startMs) || startMs < 0) {
    return 0;
  }
  if (!Number.isFinite(translationX) || !Number.isFinite(containerWidth) || containerWidth <= 0) {
    return startMs;
  }
  if (!Number.isFinite(spanMs) || spanMs <= 0 || !Number.isFinite(durationMs) || durationMs <= 0) {
    return startMs;
  }
  const dir = rtl ? -1 : 1;
  const target = startMs + dir * (translationX / containerWidth) * spanMs;
  return Math.min(durationMs, Math.max(0, target));
}

/**
 * Clock label for seek UI: m:ss under an hour, h:mm:ss above — a 2h movie
 * must not render as "120:00". Negative/bad input clamps to 0:00.
 */
export function formatClock(ms: number): string {
  const totalSeconds = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0;
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Signed seconds delta for the seek bubble ("+30" / "-45"), without a
 * unit — the UI appends the localized short unit. Zero renders as "0".
 */
export function formatSeekDelta(deltaMs: number): string {
  if (!Number.isFinite(deltaMs)) {
    return '0';
  }
  const seconds = Math.round(Math.abs(deltaMs) / 1000);
  if (seconds === 0) {
    return '0';
  }
  return deltaMs > 0 ? `+${seconds}` : `-${seconds}`;
}

/**
 * U+200E LEFT-TO-RIGHT MARK. The seek delta mixes a signed number with an
 * Arabic unit ("+1 ث"). Android runs the Unicode bidi algorithm on the
 * string CONTENT — the Text style `direction` never reaches it — and the
 * Arabic letter is a strong RTL character, so the bare string renders as
 * «ث 1+» (the "reversed label" from the v7.3.2 field recording). The mark
 * pins the paragraph base direction to LTR, keeping «+1 ث».
 */
export const LRM = '\u200E';

/** The seek bubble's delta line: signed seconds + Arabic unit, LTR-pinned. */
export function formatSeekDeltaLabel(deltaMs: number, unit: string): string {
  return `${LRM}${formatSeekDelta(deltaMs)} ${unit}`;
}

/**
 * Drag-scrub smoothing. The live frame preview used to commit only every
 * 250 ms of media AND 120 ms of wall clock, so the picture stepped instead
 * of following the finger. The player now runs in scrubbing mode (the native
 * player drops stale seeks itself), so commits can be dense: a media step of
 * ~0.2% of the duration (30..120 ms) and 33 ms (~30 Hz) of wall clock.
 */
export function scrubCommitDeltaMs(durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return 120;
  }
  return Math.min(120, Math.max(30, durationMs * 0.002));
}
export const SCRUB_COMMIT_WALL_MIN_MS = 33;

/** Fraction of the gap to the finger covered per update (0..1). */
export const SCRUB_SMOOTHING = 0.6;

/**
 * Eases the scrub position toward the finger so the readout and picture
 * glide. Snaps (no easing) when closer than `snapMs`, so it always settles
 * exactly on the finger's target and never lags at the end.
 */
export function smoothScrubMs(prevMs: number, rawMs: number, snapMs: number = 20): number {
  if (!Number.isFinite(rawMs)) {
    return Number.isFinite(prevMs) ? prevMs : 0;
  }
  if (!Number.isFinite(prevMs) || Math.abs(rawMs - prevMs) <= snapMs) {
    return rawMs;
  }
  return prevMs + (rawMs - prevMs) * SCRUB_SMOOTHING;
}

/** Seek tolerance (s) while dragging: a keyframe-near frame is fine for the
 *  preview and decodes much faster; release seeks exactly. */
export function scrubToleranceSec(durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return 0.5;
  }
  return Math.min(2, Math.max(0.25, durationMs / 1000 / 60));
}
