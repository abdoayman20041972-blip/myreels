import {
  PAGE_COMMIT_RATIO,
  PAGE_FLING_VELOCITY,
  clampIndex,
  dampOffset,
  pagerTarget,
  physicalSlot,
  prefetchIndices,
  restingOffset,
} from '../domain/photoPager';

describe('domain/photoPager — deterministic one-page flips (v6.1)', () => {
  const W = 400;
  const COUNT = 5;

  describe('pagerTarget: one page max, in the swipe direction', () => {
    it('moves to EXACTLY the next photo on a left swipe — never skips', () => {
      // A monster fling: half the gallery in one drag.
      const d = pagerTarget(1, -W * 2.5, -4000, W, COUNT);
      expect(d.target).toBe(2);
      expect(d.changed).toBe(true);
    });

    it('moves to EXACTLY the previous photo on a right swipe — never skips', () => {
      const d = pagerTarget(3, W * 1.9, 3500, W, COUNT);
      expect(d.target).toBe(2);
      expect(d.changed).toBe(true);
    });

    it('a committed drag by barely over the threshold still flips', () => {
      const d = pagerTarget(0, -W * (PAGE_COMMIT_RATIO + 0.02), 0, W, COUNT);
      expect(d.target).toBe(1);
    });

    it('a short accidental drag under the threshold cancels', () => {
      const d = pagerTarget(0, -W * 0.15, 0, W, COUNT);
      expect(d).toEqual({ target: 0, changed: false });
    });

    it('a fast flick commits even with tiny translation', () => {
      const d = pagerTarget(2, -12, -PAGE_FLING_VELOCITY - 50, W, COUNT);
      expect(d.target).toBe(3);
    });

    it('slow, short drag with direction does not commit', () => {
      const d = pagerTarget(2, -20, -100, W, COUNT);
      expect(d).toEqual({ target: 2, changed: false });
    });

    it('never advances past the LAST photo — edge swipe springs back', () => {
      const d = pagerTarget(COUNT - 1, -W * 1.5, -3000, W, COUNT);
      expect(d).toEqual({ target: COUNT - 1, changed: false });
    });

    it('never retreats past the FIRST photo — edge swipe springs back', () => {
      const d = pagerTarget(0, W * 1.5, 3000, W, COUNT);
      expect(d).toEqual({ target: 0, changed: false });
    });

    it('single photo: nothing to do', () => {
      expect(pagerTarget(0, -W, -2000, W, 1)).toEqual({ target: 0, changed: false });
      expect(pagerTarget(0, W, 2000, W, 1)).toEqual({ target: 0, changed: false });
    });

    it('zero width / empty data are safe', () => {
      expect(pagerTarget(0, -100, -100, 0, COUNT)).toEqual({ target: 0, changed: false });
      expect(pagerTarget(0, -100, -100, W, 0)).toEqual({ target: 0, changed: false });
    });

    it('an out-of-range index is clamped before deciding', () => {
      const d = pagerTarget(99, -W, 0, W, COUNT);
      expect(d.target).toBe(COUNT - 1);
      expect(d.changed).toBe(false); // past the last page: spring back
    });
  });

  describe('dampOffset: rubber-band past the edges', () => {
    it('offsets inside the range pass through untouched', () => {
      expect(dampOffset(-2 * W, W, COUNT)).toBe(-2 * W);
      expect(dampOffset(0, W, COUNT)).toBe(0);
    });

    it('dragging beyond the first page is damped, not free', () => {
      const damped = dampOffset(W, W, COUNT);
      expect(damped).toBeGreaterThan(0);
      expect(damped).toBeLessThan(W);
    });

    it('dragging beyond the last page is damped, not free', () => {
      const min = -(COUNT - 1) * W;
      const raw = min - W;
      const damped = dampOffset(raw, W, COUNT);
      // Still a little past the edge (rubbery give)…
      expect(damped).toBeLessThan(min);
      // …but far short of the full raw overshoot.
      expect(damped).toBeGreaterThan(raw);
      expect(min - damped).toBeLessThan(W * 0.5);
    });
  });

  describe('prefetchIndices: the ±2 neighbor ring', () => {
    it('prefetches both sides in the middle, NEAREST FIRST (v6.2 order)', () => {
      // v6.2 — the prefetch is sequential now, so the immediate neighbors
      // (what the next swipe lands on) must come before the ±2 ring.
      expect(prefetchIndices(2, COUNT)).toEqual([1, 3, 0, 4]);
    });

    it('clamps at the start', () => {
      expect(prefetchIndices(0, COUNT)).toEqual([1, 2]);
    });

    it('clamps at the end', () => {
      expect(prefetchIndices(COUNT - 1, COUNT)).toEqual([COUNT - 2, COUNT - 3]);
    });

    it('single photo needs nothing', () => {
      expect(prefetchIndices(0, 1)).toEqual([]);
    });
  });

  describe('clampIndex', () => {
    it('rounds and clamps into [0, count-1]', () => {
      expect(clampIndex(-3, COUNT)).toBe(0);
      expect(clampIndex(2.4, COUNT)).toBe(2);
      expect(clampIndex(2.6, COUNT)).toBe(3);
      expect(clampIndex(99, COUNT)).toBe(COUNT - 1);
      expect(clampIndex(0, 0)).toBe(0);
    });
  });
});

// ---------------------------------------------------------------------------
// v6.4 — RTL paging (user request: «جعل السحب ناحية اليمين لا اليسار»).
// ---------------------------------------------------------------------------

describe('pagerTarget rtl=true (v6.4 — drag RIGHT advances)', () => {
  const W = 400;
  const COUNT = 5;

  it('a RIGHTWARD drag advances to the next photo (mirrored)', () => {
    expect(pagerTarget(1, 0.4 * W, 0, W, COUNT, true)).toEqual({ target: 2, changed: true });
  });

  it('a LEFTWARD drag goes back to the previous photo', () => {
    expect(pagerTarget(2, -0.4 * W, 0, W, COUNT, true)).toEqual({ target: 1, changed: true });
  });

  it('a rightward FLING commits even with a tiny translation', () => {
    expect(pagerTarget(1, 30, 900, W, COUNT, true)).toEqual({ target: 2, changed: true });
  });

  it('a leftward fling goes back', () => {
    expect(pagerTarget(3, -10, -900, W, COUNT, true)).toEqual({ target: 2, changed: true });
  });

  it('an edge swipe on the LAST photo springs back (no wrap)', () => {
    expect(pagerTarget(COUNT - 1, 0.5 * W, 0, W, COUNT, true)).toEqual({
      target: COUNT - 1,
      changed: false,
    });
  });

  it('a leftward swipe on the FIRST photo springs back', () => {
    expect(pagerTarget(0, -0.5 * W, 0, W, COUNT, true)).toEqual({ target: 0, changed: false });
  });

  it('still ONE page max per swipe, never skips a neighbor', () => {
    expect(pagerTarget(0, W, 2000, W, COUNT, true)).toEqual({ target: 1, changed: true });
  });

  it('a short slow drag does not commit', () => {
    expect(pagerTarget(2, 40, 100, W, COUNT, true)).toEqual({ target: 2, changed: false });
  });

  it('rtl=false (default) keeps the LTR convention — drag LEFT advances', () => {
    expect(pagerTarget(1, -0.4 * W, 0, W, COUNT)).toEqual({ target: 2, changed: true });
    expect(pagerTarget(1, 0.4 * W, 0, W, COUNT, false)).toEqual({ target: 0, changed: true });
  });
});

describe('restingOffset + physicalSlot (v6.4 — the mirrored strip layout)', () => {
  const W = 400;
  const COUNT = 5;

  it('RTL: page 0 rests at the FAR LEFT offset (photo on the RIGHT edge)', () => {
    // Page 0's physical slot is count-1 = 4, so the strip is pulled left by
    // 4 widths to show it — the strip's RIGHT end sits in the window.
    expect(physicalSlot(0, COUNT, true)).toBe(4);
    expect(restingOffset(0, W, COUNT, true)).toBe(-4 * W);
  });

  it('RTL: the LAST page rests at offset 0 (leftmost physical slot)', () => {
    expect(physicalSlot(COUNT - 1, COUNT, true)).toBe(0);
    expect(restingOffset(COUNT - 1, W, COUNT, true)).toBe(0);
  });

  it('RTL: advancing one page moves the offset by +width (not -width)', () => {
    expect(restingOffset(2, W, COUNT, true) - restingOffset(1, W, COUNT, true)).toBe(W);
  });

  it('LTR keeps the classic layout: page i at slot i, offset -i*width', () => {
    expect(physicalSlot(2, COUNT, false)).toBe(2);
    expect(restingOffset(2, W, COUNT, false)).toBe(-2 * W);
  });

  it('degenerate inputs collapse to 0', () => {
    expect(restingOffset(0, 0, COUNT, true)).toBe(0);
    expect(restingOffset(0, W, 0, true)).toBe(0);
    expect(physicalSlot(5, 0, true)).toBe(0);
  });
});
