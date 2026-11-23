import { fireEvent, render } from '@testing-library/react-native';
import { PatternGrid } from '../features/security/PatternGrid';
import { patternDotCenter } from '../domain/lockMethods';

/**
 * v7.0.7 regression suite.
 *
 * ── THE REAL ROOT CAUSE (fixed here) ──
 *
 * A gesture that ended with FEWER than 4 dots was never reported (correct)
 * but its selection was also never CLEARED — so an aborted attempt, an
 * exploratory tap or an accidental brush left dots selected, and the NEXT
 * gesture could not re-select them (hitTest skips already-selected dots),
 * drew its first connector from a stale dot, and submitted a pattern
 * polluted with dots the user never touched in that gesture. The field
 * reports — «أضغط على نقطة فلا تُختار», «يمرّ الخط على نقاط فلا تُسجَّل»,
 * «يرسم الخط في ناحية أخرى» — match this exactly, which is why three
 * coordinate fixes (v7.0.1 / v7.0.3 / v7.0.5) did not resolve them.
 *
 * The contract now: A NEW GESTURE STARTS A NEW PATTERN — onResponderGrant
 * clears the previous selection before selecting the dot under the finger.
 *
 * ── The coordinate contract (kept from v7.0.5, hardened) ──
 *
 * - onResponderGrant carries locationX/locationY that are GRID-LOCAL
 *   (the touch target is the grid — its children are pointerEvents="none")
 *   plus pageX/pageY in a COMPLETELY different space;
 * - onResponderMove/Release carry pageX/pageY in that other space; their
 *   locationX may be garbage (the hit target is re-resolved per MOVE on
 *   Android) — but whenever it IS grid-local (finger on the grid, target
 *   re-resolves to the grid itself) the grid must prefer it and even
 *   re-anchor its pageX-origin onto it (self-healing), so a device with a
 *   broken pageX (e.g. constant) still selects the right dots.
 *
 * Every event runs with pageX/pageY displaced by (+500, +900) — a
 * Dialog-scale offset that would corrupt every selection if the grid ever
 * regressed to mixing coordinate pipelines.
 */

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({}) as never),
}));

const mockGetSetting = jest.fn(async (_db: unknown, _key: string) => null as unknown);
jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: { accentColor: 'ui.accentColor' },
  getSetting: (...args: unknown[]) => mockGetSetting(...(args as [unknown, string])),
  setSetting: jest.fn(async () => {}),
  deleteSetting: jest.fn(async () => {}),
}));

const SIDE = 264;

/** Grid-local center of dot `i` (the same math the dots are painted with). */
function center(i: number): { x: number; y: number } {
  return patternDotCenter(i, SIDE);
}

/** The page-space displacement applied to every pageX/pageY (simulates the
 *  sheet's Dialog window / any window-inset offset — it must not matter). */
const PAGE_SPACE = { dx: 500, dy: 900 };

/** How the location fields of a move/release event behave in a scenario. */
type LocationMode = 'garbage' | 'real';

type GridHandle = {
  grant: (x: number, y: number) => Promise<void>;
  move: (x: number, y: number, mode?: LocationMode) => Promise<void>;
  release: (x: number, y: number, mode?: LocationMode) => Promise<void>;
  /** A grant whose pageX/pageY are FROZEN at the given values (a device
   *  with a broken — constant — pageX pipeline). */
  grantFrozenPage: (x: number, y: number, pageX: number, pageY: number) => Promise<void>;
  /** A move whose pageX/pageY are FROZEN (broken) but location is real. */
  moveFrozenPage: (x: number, y: number, pageX: number, pageY: number) => Promise<void>;
  /** A release whose pageX/pageY are FROZEN (broken) but location is real. */
  releaseFrozenPage: (x: number, y: number, pageX: number, pageY: number) => Promise<void>;
};

async function renderGrid(onPatternComplete: (dots: number[]) => void): Promise<GridHandle> {
  const screen = await render(<PatternGrid onPatternComplete={onPatternComplete} />);
  const grid = screen.getByTestId('pattern-grid');
  // The exact native payload shape: the grant is the ONLY event guaranteed
  // to carry grid-local locationX/locationY (its target IS the grid).
  const grant = async (x: number, y: number): Promise<void> => {
    await fireEvent(grid, 'onResponderGrant', {
      nativeEvent: {
        locationX: x,
        locationY: y,
        pageX: x + PAGE_SPACE.dx,
        pageY: y + PAGE_SPACE.dy,
      },
    });
  };
  const move = async (x: number, y: number, mode: LocationMode = 'garbage'): Promise<void> => {
    await fireEvent(grid, 'onResponderMove', {
      nativeEvent: {
        // 'garbage' simulates a move whose re-resolved target is a foreign
        // view (finger off the grid); 'real' simulates the on-grid case,
        // where the re-resolved target IS the grid again.
        locationX: mode === 'real' ? x : 9999,
        locationY: mode === 'real' ? y : 9999,
        pageX: x + PAGE_SPACE.dx,
        pageY: y + PAGE_SPACE.dy,
      },
    });
  };
  const release = async (x: number, y: number, mode: LocationMode = 'garbage'): Promise<void> => {
    await fireEvent(grid, 'onResponderRelease', {
      nativeEvent: {
        locationX: mode === 'real' ? x : 9999,
        locationY: mode === 'real' ? y : 9999,
        pageX: x + PAGE_SPACE.dx,
        pageY: y + PAGE_SPACE.dy,
      },
    });
  };
  const grantFrozenPage = async (x: number, y: number, pageX: number, pageY: number): Promise<void> => {
    await fireEvent(grid, 'onResponderGrant', {
      nativeEvent: { locationX: x, locationY: y, pageX, pageY },
    });
  };
  const moveFrozenPage = async (x: number, y: number, pageX: number, pageY: number): Promise<void> => {
    await fireEvent(grid, 'onResponderMove', {
      nativeEvent: { locationX: x, locationY: y, pageX, pageY },
    });
  };
  const releaseFrozenPage = async (x: number, y: number, pageX: number, pageY: number): Promise<void> => {
    await fireEvent(grid, 'onResponderRelease', {
      nativeEvent: { locationX: x, locationY: y, pageX, pageY },
    });
  };
  return {
    grant,
    move,
    release,
    grantFrozenPage,
    moveFrozenPage,
    releaseFrozenPage,
  };
}

/**
 * Drags a finger through the given dot indices: grant on dots[0]'s center,
 * one move per remaining center, release on the last.
 * Every consecutive pair is an orthogonally adjacent pair of cells, so the
 * straight segments pass no other dot's hit circle — the expected pattern
 * is exactly `dots`.
 */
async function dragAlong(handle: GridHandle, dots: number[]): Promise<void> {
  const first = center(dots[0]);
  await handle.grant(first.x, first.y);
  for (let i = 1; i < dots.length; i += 1) {
    const c = center(dots[i]);
    await handle.move(c.x, c.y);
  }
  const last = center(dots[dots.length - 1]);
  await handle.release(last.x, last.y);
}

/**
 * A 5-dot route per starting dot; every step is between orthogonally
 * adjacent cells, so nothing outside the route can be picked up.
 */
const ROUTES: Record<number, number[]> = {
  0: [0, 1, 2, 5, 8],
  1: [1, 0, 3, 6, 7],
  2: [2, 1, 0, 3, 6],
  3: [3, 0, 1, 2, 5],
  4: [4, 3, 0, 1, 2],
  5: [5, 2, 1, 0, 3],
  6: [6, 3, 0, 1, 2],
  7: [7, 4, 3, 0, 1],
  8: [8, 5, 4, 3, 0],
};

describe('PatternGrid touch mapping (v7.0.5 contract, kept)', () => {
  for (const [start, route] of Object.entries(ROUTES)) {
    it(`touching the center of dot ${start} selects that dot first (full route registers in order)`, async () => {
      const onPatternComplete = jest.fn();
      const handle = await renderGrid(onPatternComplete);
      await dragAlong(handle, route);
      const calls = onPatternComplete.mock.calls;
      expect(calls.length).toBe(1);
      // The dot whose center the finger landed on is the pattern's FIRST
      // dot — selected exactly, never a neighbour.
      expect(calls[0][0][0]).toBe(Number(start));
      // And the whole pattern is exactly the drawn route, in order.
      expect(calls[0][0]).toEqual(route);
    });
  }

  it('dragging across the middle row registers its dots in order', async () => {
    const onPatternComplete = jest.fn();
    const handle = await renderGrid(onPatternComplete);
    // Start left of every dot's hit circle, sweep horizontally through the
    // row's centers (dots 3, 4, 5 at y = 132), then turn down to dot 8 —
    // 4 linked dots, so the pattern is reported on release.
    await handle.grant(6, 132);
    for (const x of [30, 60, 90, 120, 150, 180, 210, 240]) {
      await handle.move(x, 132);
    }
    await handle.move(220, 160);
    await handle.move(220, 190);
    await handle.release(220, 220);
    expect(onPatternComplete.mock.calls[0][0]).toEqual([3, 4, 5, 8]);
  });

  it('fast swipes with no intermediate samples still register the dots they pass over', async () => {
    const onPatternComplete = jest.fn();
    const handle = await renderGrid(onPatternComplete);
    // One grant on dot 0's center, one move straight to dot 8's center —
    // the interpolation must walk the diagonal and pick up dot 4 on the
    // way — then one move straight toward dot 6, picking up dot 7 on the
    // way, lifting BEFORE dot 6's hit circle so the pattern is exactly
    // the four pass-over dots.
    const a = center(0);
    const b = center(8);
    await handle.grant(a.x, a.y);
    await handle.move(b.x, b.y);
    await handle.release(85, 220);
    expect(onPatternComplete.mock.calls[0][0]).toEqual([0, 4, 8, 7]);
  });

  it('recalibrates on every gesture: a different page-space on the second attempt still maps exactly', async () => {
    const onPatternComplete = jest.fn();
    const screen = await render(<PatternGrid onPatternComplete={onPatternComplete} />);
    const grid = screen.getByTestId('pattern-grid');
    const fire = (
      name: 'onResponderGrant' | 'onResponderMove' | 'onResponderRelease',
      x: number,
      y: number,
      space: { dx: number; dy: number },
      gridLocal: boolean,
    ): Promise<void> =>
      fireEvent(grid, name, {
        nativeEvent: {
          locationX: gridLocal ? x : 9999,
          locationY: gridLocal ? y : 9999,
          pageX: x + space.dx,
          pageY: y + space.dy,
        },
      });
    const dragRoute = async (route: number[], space: { dx: number; dy: number }): Promise<void> => {
      const first = center(route[0]);
      await fire('onResponderGrant', first.x, first.y, space, true);
      for (let i = 1; i < route.length; i += 1) {
        const c = center(route[i]);
        await fire('onResponderMove', c.x, c.y, space, false);
      }
      const last = center(route[route.length - 1]);
      await fire('onResponderRelease', last.x, last.y, space, false);
    };

    // First gesture in a page-space displaced by (500, 900)…
    await dragRoute([0, 1, 2, 5, 8], { dx: 500, dy: 900 });
    expect(onPatternComplete.mock.calls[0][0]).toEqual([0, 1, 2, 5, 8]);

    // …then the sheet moves (new page-space (700, 1200)) and the grid is
    // reset: the very next gesture must map through the NEW origin, not the
    // stale one (this is the regression that produced wrong first dots).
    await fireEvent.press(screen.getByLabelText('reset-pattern'));
    await dragRoute([6, 3, 0, 1, 2], { dx: 700, dy: 1200 });
    expect(onPatternComplete.mock.calls[1][0]).toEqual([6, 3, 0, 1, 2]);
  });
});

describe('PatternGrid gesture lifecycle (v7.0.7 — the real root-cause fix)', () => {
  it('an aborted (< 4 dots) attempt does NOT poison the next gesture', async () => {
    const onPatternComplete = jest.fn();
    const handle = await renderGrid(onPatternComplete);

    // Gesture 1: touch dot 0 and lift — under 4 dots, so nothing is
    // reported, but (pre-v7.0.7) dot 0 STAYED selected in the ref.
    const a = center(0);
    await handle.grant(a.x, a.y);
    await handle.release(a.x, a.y);
    expect(onPatternComplete).not.toHaveBeenCalled();

    // Gesture 2 starts on that SAME dot: it must be selected again — as
    // the FIRST dot of the new pattern — and the submitted pattern must
    // contain ONLY this gesture's dots. (Pre-fix: dot 0 was skipped at
    // grant, and the first connector started from it «يرسم في ناحية أخرى».)
    await dragAlong(handle, [0, 1, 2, 5, 8]);
    expect(onPatternComplete.mock.calls).toHaveLength(1);
    expect(onPatternComplete.mock.calls[0][0]).toEqual([0, 1, 2, 5, 8]);
  });

  it('exploratory single-dot taps never accumulate across gestures (all nine dots)', async () => {
    const onPatternComplete = jest.fn();
    const handle = await renderGrid(onPatternComplete);

    // For every dot: tap it twice as two separate short gestures (the way
    // a user probes an unresponsive grid), then draw a full route that
    // STARTS on that very dot. Pre-fix, every tapped dot stayed selected:
    // after nine dots × two taps the whole grid was "already selected"
    // and nothing could ever be drawn again.
    for (const [startStr, route] of Object.entries(ROUTES)) {
      const start = Number(startStr);
      const c = center(start);
      const callsBefore = onPatternComplete.mock.calls.length;
      await handle.grant(c.x, c.y);
      await handle.release(c.x, c.y);
      await handle.grant(c.x, c.y);
      await handle.release(c.x, c.y);
      // The two taps themselves must not report anything (each is < 4 dots).
      expect(onPatternComplete.mock.calls.length).toBe(callsBefore);
      await dragAlong(handle, route);
      const calls = onPatternComplete.mock.calls;
      expect(calls[calls.length - 1][0]).toEqual(route);
      expect(calls[calls.length - 1][0][0]).toBe(start);
    }
    // 9 routes, one reported pattern each — no spurious extra callbacks.
    expect(onPatternComplete.mock.calls).toHaveLength(9);
  });

  it('a three-dot drag (one under the minimum) is not reported, and the next drag is clean', async () => {
    const onPatternComplete = jest.fn();
    const handle = await renderGrid(onPatternComplete);

    // Gesture 1: a genuine 3-dot drag — under PATTERN_MIN_DOTS, so no
    // report; its dots must not leak into the next gesture.
    await dragAlong(handle, [4, 1, 0]);
    expect(onPatternComplete).not.toHaveBeenCalled();

    // Gesture 2 reuses two of those dots plus fresh ones: exactly its own
    // five dots, in its own order.
    await dragAlong(handle, [4, 7, 8, 5, 2]);
    expect(onPatternComplete.mock.calls).toHaveLength(1);
    expect(onPatternComplete.mock.calls[0][0]).toEqual([4, 7, 8, 5, 2]);
  });
});

describe('PatternGrid triangulated mapping (v7.0.7 hardening)', () => {
  it('still selects the right dots when pageX/pageY are BROKEN (frozen) and only locationX tells the truth', async () => {
    const onPatternComplete = jest.fn();
    const handle = await renderGrid(onPatternComplete);

    // A device where the pageX pipeline reports a constant for the whole
    // gesture (the one failure mode v7.0.5 could not survive: every sample
    // mapped onto the grant point, so only the first dot ever selected).
    const route = [2, 1, 0, 3, 6];
    const first = center(route[0]);
    const frozenX = first.x + PAGE_SPACE.dx;
    const frozenY = first.y + PAGE_SPACE.dy;
    await handle.grantFrozenPage(first.x, first.y, frozenX, frozenY);
    for (let i = 1; i < route.length; i += 1) {
      const c = center(route[i]);
      await handle.moveFrozenPage(c.x, c.y, frozenX, frozenY);
    }
    const last = center(route[route.length - 1]);
    await handle.releaseFrozenPage(last.x, last.y, frozenX, frozenY);

    expect(onPatternComplete.mock.calls).toHaveLength(1);
    expect(onPatternComplete.mock.calls[0][0]).toEqual(route);
  });

  it('prefers grid-local locationX on moves and re-anchors the pageX origin (self-healing)', async () => {
    const onPatternComplete = jest.fn();
    const screen = await render(<PatternGrid onPatternComplete={onPatternComplete} />);
    const grid = screen.getByTestId('pattern-grid');
    // Every event carries REAL grid-local locationX; the page-space shifts
    // from (500, 900) to (900, 1400) MIDA-GESTURE (a keyboard lift / layout
    // shift), so the grant-calibrated origin goes stale and P is displaced
    // by (400, 500) from move 2 on. The grid must follow the hit-test (L)
    // and re-anchor its origin (heal) — the dots still map exactly.
    const fire = (
      name: 'onResponderGrant' | 'onResponderMove' | 'onResponderRelease',
      x: number,
      y: number,
      space: { dx: number; dy: number },
    ): Promise<void> =>
      fireEvent(grid, name, {
        nativeEvent: { locationX: x, locationY: y, pageX: x + space.dx, pageY: y + space.dy },
      });
    const route = [6, 3, 4, 7, 8];
    const first = center(route[0]);
    await fire('onResponderGrant', first.x, first.y, { dx: 500, dy: 900 });
    for (let i = 1; i < route.length; i += 1) {
      const c = center(route[i]);
      const space = i < 2 ? { dx: 500, dy: 900 } : { dx: 900, dy: 1400 };
      await fire('onResponderMove', c.x, c.y, space);
    }
    const last = center(route[route.length - 1]);
    await fire('onResponderRelease', last.x, last.y, { dx: 900, dy: 1400 });
    expect(onPatternComplete.mock.calls).toHaveLength(1);
    expect(onPatternComplete.mock.calls[0][0]).toEqual(route);
  });
});

describe('PatternGrid layout direction (v7.0.10)', () => {
  it('pins its own layout to LTR so RN does not mirror left-positioned dots in RTL', async () => {
    const screen = await render(<PatternGrid onPatternComplete={() => undefined} />);
    const style = screen.getByTestId('pattern-grid').props.style as unknown;
    const flat = Object.assign({}, ...(Array.isArray(style) ? style.flat(Infinity).filter(Boolean) : [style]));
    expect(flat.direction).toBe('ltr');
  });
});
