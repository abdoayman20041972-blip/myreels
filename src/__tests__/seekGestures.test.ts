import {
  HOLD_RATE_MIN,
  SEEK_SPAN_MAX_MS,
  SEEK_SPAN_MIN_MS,
  formatClock,
  formatSeekDelta,
  formatSeekDeltaLabel,
  fractionFromX,
  holdRate,
  seekSpanMs,
  seekTargetMs,
} from '../domain/seekGestures';

/**
 * Phase 6 — playback power gestures. The proportional seek span is the
 * core idea: full screen width = half the video, clamped 10s..5min, so a
 * 20s reel and a 2h movie both feel controllable with one drag.
 */

const MIN_MS = 60_000;
const HOUR_MS = 60 * MIN_MS;

describe('holdRate', () => {
  it('doubles a normal rate', () => {
    expect(holdRate(1)).toBe(2);
    expect(holdRate(1.5)).toBe(3);
  });

  it('never slows down: sub-1x rates floor at 2x', () => {
    expect(holdRate(0.5)).toBe(HOLD_RATE_MIN);
    expect(holdRate(0.75)).toBe(HOLD_RATE_MIN);
  });

  it('keeps boosting above 2x rather than capping', () => {
    expect(holdRate(2)).toBe(4);
  });

  it('treats bad rates as the floor', () => {
    expect(holdRate(Number.NaN)).toBe(HOLD_RATE_MIN);
    expect(holdRate(0)).toBe(HOLD_RATE_MIN);
    expect(holdRate(-1)).toBe(HOLD_RATE_MIN);
  });
});

describe('seekSpanMs', () => {
  it('spans half the duration for mid-length videos', () => {
    expect(seekSpanMs(10 * MIN_MS)).toBe(5 * MIN_MS);
  });

  it('clamps short reels to the 10s minimum', () => {
    expect(seekSpanMs(20_000)).toBe(SEEK_SPAN_MIN_MS);
    expect(seekSpanMs(5_000)).toBe(SEEK_SPAN_MIN_MS);
  });

  it('clamps movies to the 5min maximum', () => {
    expect(seekSpanMs(2 * HOUR_MS)).toBe(SEEK_SPAN_MAX_MS);
    expect(seekSpanMs(HOUR_MS)).toBe(SEEK_SPAN_MAX_MS);
  });

  it('disables seeking for bad duration metadata', () => {
    expect(seekSpanMs(0)).toBe(0);
    expect(seekSpanMs(-100)).toBe(0);
    expect(seekSpanMs(Number.NaN)).toBe(0);
  });
});

describe('seekTargetMs', () => {
  const DURATION = 10 * MIN_MS;
  const SPAN = 5 * MIN_MS;
  const WIDTH = 400;

  it('seeks forward proportionally to the drag', () => {
    expect(seekTargetMs(2 * MIN_MS, WIDTH / 2, WIDTH, DURATION, SPAN)).toBe(2 * MIN_MS + 2.5 * MIN_MS);
  });

  it('seeks backward with negative drags (clamped at 0)', () => {
    expect(seekTargetMs(4 * MIN_MS, -WIDTH / 2, WIDTH, DURATION, SPAN)).toBe(1.5 * MIN_MS);
    expect(seekTargetMs(2 * MIN_MS, -WIDTH / 2, WIDTH, DURATION, SPAN)).toBe(0);
  });

  it('clamps to the video bounds', () => {
    expect(seekTargetMs(9 * MIN_MS, WIDTH, WIDTH, DURATION, SPAN)).toBe(DURATION);
    expect(seekTargetMs(5_000, -WIDTH, WIDTH, DURATION, SPAN)).toBe(0);
  });

  it('stays put for bad width or span (never jumps)', () => {
    expect(seekTargetMs(2 * MIN_MS, 200, 0, DURATION, SPAN)).toBe(2 * MIN_MS);
    expect(seekTargetMs(2 * MIN_MS, 200, WIDTH, DURATION, 0)).toBe(2 * MIN_MS);
  });

  it('treats a bad start as the beginning', () => {
    expect(seekTargetMs(Number.NaN, 200, WIDTH, DURATION, SPAN)).toBe(0);
    expect(seekTargetMs(-50, 200, WIDTH, DURATION, SPAN)).toBe(0);
  });

  // v2.1 — RTL: swipe toward the physical LEFT (negative translationX)
  // seeks FORWARD; swipe RIGHT seeks BACKWARD.
  it('rtl=true: dragging left (−width/2) moves +span/2', () => {
    expect(seekTargetMs(0, -WIDTH / 2, WIDTH, 60_000, 60_000, true)).toBe(30_000);
  });

  it('rtl=true: dragging right (+width/2) moves −span/2', () => {
    expect(seekTargetMs(40_000, WIDTH / 2, WIDTH, 60_000, 60_000, true)).toBe(10_000);
  });

  it('rtl=true: still clamps at 0 and at the duration', () => {
    expect(seekTargetMs(10_000, WIDTH / 2, WIDTH, 60_000, 60_000, true)).toBe(0);
    expect(seekTargetMs(50_000, -WIDTH / 2, WIDTH, 60_000, 60_000, true)).toBe(60_000);
  });
});

describe('fractionFromX (v2.1 RTL progress mapping)', () => {
  it('rtl=true: the right edge is 0, the left edge is 1', () => {
    expect(fractionFromX(0, 400, true)).toBe(1);
    expect(fractionFromX(400, 400, true)).toBe(0);
  });

  it('rtl=true: mid-point maps to 0.5', () => {
    expect(fractionFromX(200, 400, true)).toBe(0.5);
  });

  it('rtl=false (LTR): the left edge is 0, the right edge is 1', () => {
    expect(fractionFromX(100, 400, false)).toBe(0.25);
    expect(fractionFromX(0, 400, false)).toBe(0);
    expect(fractionFromX(400, 400, false)).toBe(1);
  });

  it('clamps out-of-range x into 0..1', () => {
    expect(fractionFromX(-50, 400, true)).toBe(1);
    expect(fractionFromX(999, 400, true)).toBe(0);
  });

  it('bad input -> 0 (never seeks on garbage)', () => {
    expect(fractionFromX(Number.NaN, 400, true)).toBe(0);
    expect(fractionFromX(100, 0, true)).toBe(0);
    expect(fractionFromX(100, -5, true)).toBe(0);
    expect(fractionFromX(Number.NaN, Number.NaN, false)).toBe(0);
  });
});

describe('formatClock', () => {
  it('formats m:ss under an hour', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(65_000)).toBe('1:05');
    expect(formatClock(599_900)).toBe('9:59');
  });

  it('formats h:mm:ss at an hour and above', () => {
    expect(formatClock(HOUR_MS)).toBe('1:00:00');
    expect(formatClock(HOUR_MS + 61_000)).toBe('1:01:01');
  });

  it('clamps bad input to 0:00', () => {
    expect(formatClock(-5_000)).toBe('0:00');
    expect(formatClock(Number.NaN)).toBe('0:00');
  });
});

describe('formatSeekDelta', () => {
  it('formats signed seconds without a unit', () => {
    expect(formatSeekDelta(30_000)).toBe('+30');
    expect(formatSeekDelta(-45_000)).toBe('-45');
  });

  it('renders zero and bad input as 0', () => {
    expect(formatSeekDelta(0)).toBe('0');
    expect(formatSeekDelta(400)).toBe('0');
    expect(formatSeekDelta(Number.NaN)).toBe('0');
  });
});

describe('formatSeekDeltaLabel (v7.3.3 bidi fix)', () => {
  it('pins the signed delta + Arabic unit LTR with a leading LRM', () => {
    // The v7.3.2 field recording rendered this line as «ث 1+»: Android's
    // bidi algorithm treats the Arabic unit as the strong character and
    // flips the whole line. The leading LEFT-TO-RIGHT MARK keeps «+1 ث».
    expect(formatSeekDeltaLabel(1_000, 'ث')).toBe('\u200E+1 ث');
    expect(formatSeekDeltaLabel(-4_000, 'ث')).toBe('\u200E-4 ث');
    expect(formatSeekDeltaLabel(0, 'ث')).toBe('\u200E0 ث');
  });

  it('starts with exactly one LRM before any digit or sign', () => {
    const label = formatSeekDeltaLabel(30_000, 'ث');
    expect(label.startsWith('\u200E')).toBe(true);
    expect(label.indexOf('+')).toBe(1);
    expect(label.endsWith(' ث')).toBe(true);
  });
});
