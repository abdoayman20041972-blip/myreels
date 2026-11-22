import { fireEvent, render } from '@testing-library/react-native';
import { PatternGrid } from '../features/security/PatternGrid';
import { patternDotCenter } from '../domain/lockMethods';

/**
 * v7.0.5 regression — the field report:
 * «أضع إصبعي على نقطة فيُرسم الخط في نقطة أخرى، أو لا تُختار النقطة التي
 * ألمسها؛ وأحيانًا أمرّ بإصبعي على نقطة في الطريق فلا تُسجَّل».
 *
 * Root cause (see the PatternGrid header): the grid subtracted two
 * DIFFERENT measurement pipelines — touch pageX/pageY (root-view space of
 * whatever window hosts the grid) minus measureInWindow (fabric shadow-tree
 * space, returned asynchronously). Any disagreement became a constant offset
 * on every sample, and the async callback raced the first move events of
 * every gesture.
 *
 * These tests lock in the FIXED contract, at the component level, against
 * the exact native event shape the fix consumes:
 *
 * - onResponderGrant carries locationX/locationY that are GRID-LOCAL
 *   (the touch target is the grid — its children are pointerEvents="none")
 *   plus pageX/pageY in a COMPLETELY different space;
 * - onResponderMove/Release carry pageX/pageY in that other space only —
 *   their locationX is deliberately garbage, because on a device the hit
 *   target is re-resolved on every MOVE (JSTouchDispatcher), so a move's
 *   locationX can belong to a foreign view; the grid must never read it.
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

type GridHandle = {
  grant: (x: number, y: number) => Promise<void>;
  move: (x: number, y: number) => Promise<void>;
  release: (x: number, y: number) => Promise<void>;
};

async function renderGrid(onPatternComplete: (dots: number[]) => void): Promise<GridHandle> {
  const screen = await render(<PatternGrid onPatternComplete={onPatternComplete} />);
  const grid = screen.getByTestId('pattern-grid');
  // The exact native payload shape: the grant is the ONLY event whose
  // locationX/locationY are grid-local (its target IS the grid).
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
  const move = async (x: number, y: number): Promise<void> => {
    await fireEvent(grid, 'onResponderMove', {
      nativeEvent: {
        // Deliberately NOT grid-local: on a device the MOVE target is
        // re-resolved per event, so locationX on moves is unreliable and
        // the grid must ignore it.
        locationX: 9999,
        locationY: 9999,
        pageX: x + PAGE_SPACE.dx,
        pageY: y + PAGE_SPACE.dy,
      },
    });
  };
  const release = async (x: number, y: number): Promise<void> => {
    await fireEvent(grid, 'onResponderRelease', {
      nativeEvent: {
        locationX: 9999,
        locationY: 9999,
        pageX: x + PAGE_SPACE.dx,
        pageY: y + PAGE_SPACE.dy,
      },
    });
  };
  return { grant, move, release };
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

describe('PatternGrid touch mapping (v7.0.5)', () => {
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
