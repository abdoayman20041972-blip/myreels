import {
  RESUME_MAX_FRACTION,
  RESUME_MIN_DURATION_MS,
  RESUME_MIN_WATCHED_MS,
  resumePositionMs,
} from '../domain/resume';

/**
 * Phase 4 — resume policy for long videos. Short-form behavior must be
 * COMPLETELY unchanged: clips always start at 0. Only long, meaningfully
 * and incompletely watched videos resume.
 */

const LONG_MS = 10 * 60 * 1000; // 10 minutes
const SHORT_MS = 30 * 1000; // 30s clip

describe('resumePositionMs', () => {
  it('never resumes a short video, however much is watched', () => {
    expect(resumePositionMs(25_000, SHORT_MS, false)).toBeNull();
    expect(resumePositionMs(SHORT_MS - 1, SHORT_MS, false)).toBeNull();
  });

  it('does not resume trivial progress on a long video', () => {
    // 5s or 14s watched of a 10-minute video: an accidental swipe, not progress.
    expect(resumePositionMs(5_000, LONG_MS, false)).toBeNull();
    expect(resumePositionMs(RESUME_MIN_WATCHED_MS - 1, LONG_MS, false)).toBeNull();
  });

  it('resumes meaningful progress on a long video at the exact watch point', () => {
    expect(resumePositionMs(120_000, LONG_MS, false)).toBe(120_000);
    expect(resumePositionMs(RESUME_MIN_WATCHED_MS, LONG_MS, false)).toBe(RESUME_MIN_WATCHED_MS);
  });

  it('restarts a video that is essentially finished', () => {
    const nearEnd = LONG_MS * RESUME_MAX_FRACTION;
    expect(resumePositionMs(nearEnd, LONG_MS, false)).toBeNull();
    expect(resumePositionMs(LONG_MS - 1, LONG_MS, false)).toBeNull();
  });

  it('restarts a video already marked seen (even with mid position)', () => {
    expect(resumePositionMs(120_000, LONG_MS, true)).toBeNull();
  });

  it('restarts on the duration boundary exactly (long video)', () => {
    expect(resumePositionMs(RESUME_MIN_DURATION_MS - 1, RESUME_MIN_DURATION_MS, false)).toBeNull();
    // A video exactly at the min duration is "long" and mid progress resumes.
    expect(resumePositionMs(60_000, RESUME_MIN_DURATION_MS, false)).toBe(60_000);
  });

  it('handles bad data defensively', () => {
    expect(resumePositionMs(120_000, 0, false)).toBeNull(); // missing duration
    expect(resumePositionMs(Number.NaN, LONG_MS, false)).toBeNull();
    expect(resumePositionMs(120_000, Number.NaN, false)).toBeNull();
    expect(resumePositionMs(-5_000, LONG_MS, false)).toBeNull(); // negative -> below min
  });
});
