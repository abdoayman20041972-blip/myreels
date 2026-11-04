import {
  LONG_VIDEO_MS,
  SHORT_FORWARD_BUFFER_S,
  SHORT_MIN_BUFFER_S,
  LONG_FORWARD_BUFFER_S,
  LONG_MIN_BUFFER_S,
  bufferPolicyForDuration,
} from '../domain/playbackBuffer';

/**
 * v4.1 — adaptive buffering for long videos.
 *
 * Short clips must reproduce the v3.2 values EXACTLY (fast reel switching);
 * long videos (>= 10 minutes) get the deeper cushion (90s forward / 3s resume
 * gate) so a 2h movie doesn't stutter through unbuffered regions.
 */

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

describe('bufferPolicyForDuration', () => {
  it('keeps the v3.2 policy for short videos (unchanged behavior)', () => {
    const p = bufferPolicyForDuration(30_000);
    expect(p).toEqual({
      preferredForwardBufferDuration: SHORT_FORWARD_BUFFER_S,
      minBufferForPlayback: SHORT_MIN_BUFFER_S,
      prioritizeTimeOverSizeThreshold: true,
    });
    expect(SHORT_FORWARD_BUFFER_S).toBe(30);
    expect(SHORT_MIN_BUFFER_S).toBe(1.5);
  });

  it('upgrades to the deep cushion at the long-video threshold', () => {
    const p = bufferPolicyForDuration(LONG_VIDEO_MS);
    expect(p.preferredForwardBufferDuration).toBe(LONG_FORWARD_BUFFER_S);
    expect(p.minBufferForPlayback).toBe(LONG_MIN_BUFFER_S);
    expect(LONG_FORWARD_BUFFER_S).toBe(90);
    expect(LONG_MIN_BUFFER_S).toBe(3);
  });

  it('one millisecond below the threshold is still the short policy', () => {
    const p = bufferPolicyForDuration(LONG_VIDEO_MS - 1);
    expect(p.preferredForwardBufferDuration).toBe(SHORT_FORWARD_BUFFER_S);
  });

  it('treats a 2h movie as long', () => {
    const p = bufferPolicyForDuration(2 * HOUR);
    expect(p.preferredForwardBufferDuration).toBe(LONG_FORWARD_BUFFER_S);
    expect(p.prioritizeTimeOverSizeThreshold).toBe(true);
  });

  it('bad durations (0/NaN/negative) fall back to the short policy', () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(bufferPolicyForDuration(bad).preferredForwardBufferDuration).toBe(
        SHORT_FORWARD_BUFFER_S,
      );
    }
  });
});
