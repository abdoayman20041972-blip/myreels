import { shouldLockOnResume } from '../domain/lockLogic';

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
