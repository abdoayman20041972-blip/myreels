import { likedAfterDoubleTap } from '../domain/likeRules';

/**
 * Phase 5 — double-tap-to-like rules. TikTok semantics: a double tap is
 * always an endorsement; only the heart button can unlike.
 */
describe('likedAfterDoubleTap', () => {
  it('likes an unliked video', () => {
    expect(likedAfterDoubleTap(0)).toBe(1);
  });

  it('never unlikes an already-liked video (repeated taps must not flap)', () => {
    expect(likedAfterDoubleTap(1)).toBe(1);
  });
});
