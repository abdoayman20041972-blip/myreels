import {
  PREFETCH_FREE_RESERVE_BYTES,
  PREFETCH_MAX_VIDEO_BYTES,
  PREFETCH_TOTAL_BYTES,
  canPrefetch,
} from '../domain/playbackBudget';

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

describe('canPrefetch', () => {
  it('small videos with plenty of space prefetch as before', () => {
    expect(canPrefetch({ videoBytes: 20 * MIB, heldBytes: 60 * MIB, freeBytes: 10 * GIB })).toBe(
      true,
    );
  });
  it('a single huge video is never prefetched', () => {
    expect(
      canPrefetch({
        videoBytes: PREFETCH_MAX_VIDEO_BYTES + 1,
        heldBytes: 0,
        freeBytes: 100 * GIB,
      }),
    ).toBe(false);
    expect(
      canPrefetch({ videoBytes: PREFETCH_MAX_VIDEO_BYTES, heldBytes: 0, freeBytes: 100 * GIB }),
    ).toBe(true);
  });
  it('the copies together stay under the total cap', () => {
    expect(
      canPrefetch({
        videoBytes: 300 * MIB,
        heldBytes: PREFETCH_TOTAL_BYTES - 300 * MIB,
        freeBytes: 100 * GIB,
      }),
    ).toBe(true);
    expect(
      canPrefetch({
        videoBytes: 300 * MIB,
        heldBytes: PREFETCH_TOTAL_BYTES - 300 * MIB + 1,
        freeBytes: 100 * GIB,
      }),
    ).toBe(false);
  });
  it('keeps the free-space reserve after the copy', () => {
    const v = 100 * MIB;
    expect(
      canPrefetch({ videoBytes: v, heldBytes: 0, freeBytes: v + PREFETCH_FREE_RESERVE_BYTES }),
    ).toBe(true);
    expect(
      canPrefetch({ videoBytes: v, heldBytes: 0, freeBytes: v + PREFETCH_FREE_RESERVE_BYTES - 1 }),
    ).toBe(false);
  });
  it('unknown size or unknown free space never prefetches', () => {
    expect(canPrefetch({ videoBytes: Number.NaN, heldBytes: 0, freeBytes: 10 * GIB })).toBe(false);
    expect(canPrefetch({ videoBytes: 0, heldBytes: 0, freeBytes: 10 * GIB })).toBe(false);
    expect(canPrefetch({ videoBytes: MIB, heldBytes: 0, freeBytes: Number.NaN })).toBe(false);
    expect(canPrefetch({ videoBytes: MIB, heldBytes: Number.NaN, freeBytes: 10 * GIB })).toBe(
      false,
    );
  });
});
