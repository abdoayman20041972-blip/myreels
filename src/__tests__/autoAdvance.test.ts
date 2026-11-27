import {
  AUTO_ADVANCE_TOLERANCE_S,
  shouldAutoAdvance,
  shouldResetAdvanceLatch,
} from '../domain/autoAdvance';

describe('autoAdvance (v6.0 — auto-scroll policy)', () => {
  it('advances only when enabled, active, not already fired, and at the end', () => {
    const duration = 30;
    expect(shouldAutoAdvance(true, true, false, 30, duration)).toBe(true);
    expect(shouldAutoAdvance(true, true, false, duration - AUTO_ADVANCE_TOLERANCE_S + 0.01, duration)).toBe(true);
    expect(shouldAutoAdvance(false, true, false, 30, duration)).toBe(false); // setting off
    expect(shouldAutoAdvance(true, false, false, 30, duration)).toBe(false); // preloaded neighbor
    expect(shouldAutoAdvance(true, true, true, 30, duration)).toBe(false); // already fired (latch)
    expect(shouldAutoAdvance(true, true, false, 25, duration)).toBe(false); // mid-playback
  });

  it('never fires with an unknown duration or a zero current time', () => {
    expect(shouldAutoAdvance(true, true, false, 0, 30)).toBe(false);
    expect(shouldAutoAdvance(true, true, false, 10, 0)).toBe(false);
    expect(shouldAutoAdvance(true, true, false, 10, Number.NaN)).toBe(false);
  });

  it('fires exactly once per end (the latch) and re-arms on a seek back', () => {
    const duration = 12;
    // Last timeUpdate lands 0.5s before the end — still counts.
    expect(shouldAutoAdvance(true, true, false, duration - 0.5, duration)).toBe(true);
    // Second tick at the same position does nothing.
    expect(shouldAutoAdvance(true, true, true, duration, duration)).toBe(false);
    // A seek back re-arms the latch…
    expect(shouldResetAdvanceLatch(4, duration)).toBe(true);
    // …so the next end advances again.
    expect(shouldAutoAdvance(true, true, false, duration, duration)).toBe(true);
  });

  it('does not re-arm while sitting at the very end (no double skip loop)', () => {
    const duration = 12;
    expect(shouldResetAdvanceLatch(duration, duration)).toBe(false);
    expect(shouldResetAdvanceLatch(duration - 0.7, duration)).toBe(false);
  });

  it('treats an unknown duration as a fresh video (latch re-armed)', () => {
    expect(shouldResetAdvanceLatch(999, 0)).toBe(true);
  });
});

describe('8.0.0 phase 1: auto-scroll with a sheet open', () => {
  it('a blocked advance (sheet or dialog open) never fires, even at the end', () => {
    expect(shouldAutoAdvance(true, true, false, 30, 30, true)).toBe(false);
    expect(shouldAutoAdvance(true, true, false, 30, 30, false)).toBe(true);
    expect(shouldAutoAdvance(true, true, false, 30, 30)).toBe(true);
  });
});
