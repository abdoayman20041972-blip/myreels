/**
 * v7.3.3 — the three progress-bar bugs from the v7.3.2 field recording:
 *
 * 1. STALE SNAP ON TOUCH-DOWN. `onBegin` used to only flip `touching`, so
 *    the fill and the time card jumped to the PREVIOUS drag's fraction (0%
 *    before the first drag) until the finger moved 10dp. Now the drag
 *    seeds from the touch point in the same callback.
 * 2. A FAILED END COMMITTED. RNGH calls onEnd with success=false when the
 *    gesture breaks after activation (vertical slip past failOffsetY, a
 *    stolen touch); the old handler committed that x anyway and the video
 *    jumped to a spot the user never aimed at.
 * 3. CHOPPY FILL. The shared timeUpdate event only fires every 0.5s; the
 *    bar now samples the clock at 10 Hz while the player is playing.
 */
import { act, render } from '@testing-library/react-native';
import { ProgressBar } from '../features/feed/ProgressBar';
import type { VideoPlayer } from 'expo-video';

let capturedPan: { handlers: Record<string, (...args: never[]) => void> } | null = null;

jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual('react-native-gesture-handler');
  return {
    ...actual,
    GestureDetector: ({ gesture, children }: { gesture: never; children: React.ReactNode }) => {
      capturedPan = gesture;
      return children;
    },
  };
});

jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({})) }));

type L = (e: { currentTime: number }) => void;
function fake(duration: number) {
  const ls: L[] = [];
  return {
    duration,
    currentTime: 0,
    playing: false,
    addListener: (_e: string, cb: L) => {
      ls.push(cb);
      return { remove: () => ls.splice(ls.indexOf(cb), 1) };
    },
    emit: (t: number) => ls.forEach((cb) => cb({ currentTime: t })),
  };
}

function fillWidth(screen: Awaited<ReturnType<typeof render>>): string {
  const style = screen.getByTestId('progress-fill').props.style as { width: string }[];
  return style.find((s) => typeof s?.width === 'string')!.width;
}

async function renderBar(width = 400) {
  const player = fake(100); // 100 s duration → 1 fraction == 100 s
  const screen = await render(
    <ProgressBar player={player as unknown as VideoPlayer} fallbackDurationMs={100_000} />,
  );
  await act(async () => player.emit(25)); // bar parked at 25%
  await act(async () => {
    screen.getByTestId('progress-hit-area').props.onLayout({
      nativeEvent: { layout: { width, height: 28 } },
    });
  });
  return { player, screen };
}

const fire = (name: string, ...args: unknown[]): void => {
  if (!capturedPan) {
    throw new Error('pan not captured');
  }
  (capturedPan.handlers[name] as (...a: unknown[]) => void)(...args);
};

it('seeds the drag from the touch point (no snap to the stale fraction)', async () => {
  const { screen } = await renderBar();
  // RTL bar: x=100 of a 400-wide hit area is 75% (the right edge is 0%).
  await act(async () => fire('onBegin', { x: 100, y: 10 }));
  expect(fillWidth(screen)).toBe('75%');
});

it('a FAILED end does not commit — the video stays where it was', async () => {
  const { player, screen } = await renderBar();
  await act(async () => fire('onBegin', { x: 100, y: 10 }));
  await act(async () => fire('onUpdate', { x: 100, y: 10 }));
  await act(async () => fire('onEnd', { x: 100, y: 10 }, false));
  expect(player.currentTime).toBe(0); // untouched, not 75
  // …and the bar falls back to the real position (25%), not the drag's.
  expect(fillWidth(screen)).toBe('25%');
});

it('a successful end commits the aimed fraction to the player', async () => {
  const { player, screen } = await renderBar();
  await act(async () => fire('onBegin', { x: 100, y: 10 }));
  await act(async () => fire('onUpdate', { x: 100, y: 10 }));
  await act(async () => fire('onEnd', { x: 100, y: 10 }, true));
  expect(player.currentTime).toBe(75);
  expect(fillWidth(screen)).toBe('75%');
});

it('samples the clock at 10 Hz while playing (the 0.5s event is too coarse)', async () => {
  // Fake timers BEFORE the render: the tick interval is created on mount.
  jest.useFakeTimers();
  const { player, screen } = await renderBar();
  player.playing = true;
  try {
    await act(async () => {
      player.currentTime = 40;
      jest.advanceTimersByTime(100);
    });
    expect(fillWidth(screen)).toBe('40%');
    await act(async () => {
      player.currentTime = 40.2;
      jest.advanceTimersByTime(100);
    });
    expect(fillWidth(screen)).toBe('40.2%');
    // Paused players (every neighbor cell) never tick.
    player.playing = false;
    await act(async () => {
      player.currentTime = 90;
      jest.advanceTimersByTime(300);
    });
    expect(fillWidth(screen)).toBe('40.2%');
  } finally {
    jest.useRealTimers();
  }
});
