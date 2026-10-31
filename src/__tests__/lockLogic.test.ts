import { isLockSuppressed, shouldLockOnResume } from '../domain/lockLogic';

/** v2.1 — pure lock policy. */
describe('shouldLockOnResume', () => {
  it('never locks when the app was never backgrounded', () => {
    expect(shouldLockOnResume(null, 1_000_000, 0)).toBe(false);
    expect(shouldLockOnResume(null, 1_000_000, 300)).toBe(false);
  });

  it('locks immediately when the timeout is 0', () => {
    expect(shouldLockOnResume(1_000_000, 1_000_001, 0)).toBe(true);
  });

  it('does not lock before the timeout elapses (29s of a 30s timeout)', () => {
    expect(shouldLockOnResume(1_000_000, 1_000_000 + 29_000, 30)).toBe(false);
  });

  it('locks exactly at the timeout (30s of a 30s timeout)', () => {
    expect(shouldLockOnResume(1_000_000, 1_000_000 + 30_000, 30)).toBe(true);
  });

  it('locks well after the timeout', () => {
    expect(shouldLockOnResume(1_000_000, 1_000_000 + 600_000, 60)).toBe(true);
  });
});

/**
 * v3.0 — system-dialog suppression: the Android 13+ delete/export confirm
 * "backgrounds" the app briefly; that must NEVER re-engage the app lock.
 * The fingerprint stays reserved for app entry and hidden-folder entry.
 */
describe('isLockSuppressed', () => {
  it('suppresses while a system dialog is on screen', () => {
    expect(isLockSuppressed(true, 0, 1_000_000)).toBe(true);
    // Even with a long-past grace window armed.
    expect(isLockSuppressed(true, 500_000, 1_000_000)).toBe(true);
  });

  it('suppresses inside the grace window after a dialog closes', () => {
    const until = 1_000_000 + 2_500;
    expect(isLockSuppressed(false, until, 1_000_000)).toBe(true);
    expect(isLockSuppressed(false, until, 1_000_000 + 2_499)).toBe(true);
  });

  it('stops suppressing once the grace window expires', () => {
    const until = 1_000_000 + 2_500;
    expect(isLockSuppressed(false, until, 1_000_000 + 2_500)).toBe(false);
    expect(isLockSuppressed(false, until, 1_000_000 + 60_000)).toBe(false);
  });

  it('never suppresses with no dialog and no window armed', () => {
    expect(isLockSuppressed(false, 0, 1_000_000)).toBe(false);
    // A zero timestamp means "never armed", not "armed until epoch 0".
    expect(isLockSuppressed(false, 0, 0)).toBe(false);
  });

  it('a dialog wins over an expired window', () => {
    expect(isLockSuppressed(true, 500_000, 1_000_000)).toBe(true);
  });
});
