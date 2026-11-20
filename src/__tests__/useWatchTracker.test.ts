import { renderHook, act } from '@testing-library/react-native';
import { AppState } from 'react-native';
import type { VideoPlayer } from 'expo-video';
import { useWatchTracker } from '../features/feed/useWatchTracker';
import { useLibraryStore } from '../state/libraryStore';

/**
 * Watch-tracker behavior (plan 5.4) tested against a fake player:
 * deltas count ONLY while playing + foreground, 0 < delta <= 1500 ms,
 * flush every 5 s and on pause / background / unmount.
 */

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fake: true })),
}));

// AppState interception: collect 'change' listeners + control currentState.
const stateListeners: ((state: string) => void)[] = [];
let mockCurrentState = 'active';

beforeAll(() => {
  jest.spyOn(AppState, 'addEventListener').mockImplementation(
    ((_type: string, listener: (state: string) => void) => {
      stateListeners.push(listener);
      return {
        remove: () => {
          const i = stateListeners.indexOf(listener);
          if (i >= 0) {
            stateListeners.splice(i, 1);
          }
        },
      };
    }) as unknown as typeof AppState.addEventListener,
  );
  Object.defineProperty(AppState, 'currentState', {
    get: () => mockCurrentState,
    configurable: true,
  });
});

function goBackground(): void {
  mockCurrentState = 'background';
  for (const cb of [...stateListeners]) {
    cb('background');
  }
}

type Listener = (event: unknown) => void;

class FakePlayer {
  listeners = new Map<string, Listener[]>();
  currentTime = 0;
  playing = false;
  /** v6.10.x (V-09) — the live playback rate the tracker normalizes by. */
  playbackRate = 1;

  addListener(event: string, cb: Listener): { remove: () => void } {
    const arr = this.listeners.get(event) ?? [];
    arr.push(cb);
    this.listeners.set(event, arr);
    return {
      remove: () => {
        const a = this.listeners.get(event) ?? [];
        const i = a.indexOf(cb);
        if (i >= 0) {
          a.splice(i, 1);
        }
      },
    };
  }

  emit(event: string, payload: unknown): void {
    for (const cb of [...(this.listeners.get(event) ?? [])]) {
      cb(payload);
    }
  }

  asPlayer(): VideoPlayer {
    return this as unknown as VideoPlayer;
  }
}

let addWatchTime: jest.Mock;

async function setup(active = true, player = new FakePlayer()) {
  const rendered = await renderHook(
    ({ isActive, p }: { isActive: boolean; p: VideoPlayer }) =>
      useWatchTracker(isActive ? 'v1' : null, p, isActive),
    { initialProps: { isActive: active, p: player.asPlayer() } },
  );
  return { rendered, player };
}

beforeEach(() => {
  stateListeners.length = 0;
  mockCurrentState = 'active';
  addWatchTime = jest.fn(async () => {});
  useLibraryStore.setState({ addWatchTime } as Partial<ReturnType<typeof useLibraryStore.getState>>);
});

describe('useWatchTracker delta filtering', () => {
  it('counts small positive deltas and flushes at the 5 s boundary', async () => {
    const player = new FakePlayer();
    player.playing = true;
    const { rendered } = await setup(true, player);

    await act(async () => {
      player.emit('timeUpdate', { currentTime: 0.5 }); // +500
      player.emit('timeUpdate', { currentTime: 1.0 }); // +500
      player.emit('timeUpdate', { currentTime: 5.0 }); // +4000 -> seek, skipped
      player.emit('timeUpdate', { currentTime: 5.5 }); // +500
      player.emit('timeUpdate', { currentTime: 6.5 }); // +1000
      player.emit('timeUpdate', { currentTime: 9.0 }); // +2500 -> seek, skipped
      player.emit('timeUpdate', { currentTime: 9.5 }); // +500
      player.emit('timeUpdate', { currentTime: 10.5 }); // +1000
      player.emit('timeUpdate', { currentTime: 11.0 }); // +500
      player.emit('timeUpdate', { currentTime: 11.5 }); // +500 -> total 5000 -> flush
    });

    expect(addWatchTime).toHaveBeenCalledTimes(1);
    expect(addWatchTime).toHaveBeenCalledWith('v1', 5000);
    await rendered.unmount();
  });

  it('ignores deltas while paused, resumes after playingChange(true), flushes on pause', async () => {
    const player = new FakePlayer();
    player.playing = true;
    const { rendered } = await setup(true, player);

    await act(async () => {
      player.emit('timeUpdate', { currentTime: 0.5 }); // +500
      player.emit('playingChange', { isPlaying: false }); // flush 500
    });
    expect(addWatchTime).toHaveBeenCalledWith('v1', 500);
    addWatchTime.mockClear();

    await act(async () => {
      player.emit('timeUpdate', { currentTime: 1.0 }); // paused -> ignored
      player.emit('timeUpdate', { currentTime: 1.5 }); // paused -> ignored
    });
    expect(addWatchTime).not.toHaveBeenCalled();

    await act(async () => {
      player.emit('playingChange', { isPlaying: true });
      player.emit('timeUpdate', { currentTime: 2.0 }); // +500
    });
    expect(addWatchTime).not.toHaveBeenCalled(); // below flush threshold, no pause yet

    await act(async () => {
      player.emit('playingChange', { isPlaying: false });
    });
    expect(addWatchTime).toHaveBeenCalledWith('v1', 500);
    await rendered.unmount();
  });

  it('flushes and stops counting when the app goes to background', async () => {
    const player = new FakePlayer();
    player.playing = true;
    const { rendered } = await setup(true, player);

    await act(async () => {
      player.emit('timeUpdate', { currentTime: 0.5 }); // +500
      player.emit('timeUpdate', { currentTime: 1.0 }); // +500
      player.emit('timeUpdate', { currentTime: 1.5 }); // +500
      player.emit('timeUpdate', { currentTime: 2.0 }); // +500 -> 2000
    });
    await act(async () => {
      goBackground();
    });
    expect(addWatchTime).toHaveBeenCalledTimes(1);
    expect(addWatchTime).toHaveBeenCalledWith('v1', 2000);
    addWatchTime.mockClear();

    await act(async () => {
      player.emit('timeUpdate', { currentTime: 2.5 }); // background -> ignored
    });
    expect(addWatchTime).not.toHaveBeenCalled();
    await rendered.unmount();
  });

  it('a loop wrap (negative delta) is not counted; watching after it continues', async () => {
    const player = new FakePlayer();
    player.playing = true;
    player.currentTime = 11.5;
    const { rendered } = await setup(true, player);

    await act(async () => {
      player.emit('timeUpdate', { currentTime: 12.0 }); // +500 -> 500
      player.emit('timeUpdate', { currentTime: 0.2 }); // loop wrap -> negative, skipped
      player.emit('timeUpdate', { currentTime: 0.7 }); // +500 -> 1000
    });
    await act(async () => {
      player.emit('playingChange', { isPlaying: false }); // flush
    });
    expect(addWatchTime).toHaveBeenCalledWith('v1', 1000);
    await rendered.unmount();
  });

  it('flushes the remainder on unmount (leaving the item)', async () => {
    const player = new FakePlayer();
    player.playing = true;
    const { rendered } = await setup(true, player);

    await act(async () => {
      player.emit('timeUpdate', { currentTime: 0.5 }); // +500
      player.emit('timeUpdate', { currentTime: 1.0 }); // +500
      player.emit('timeUpdate', { currentTime: 1.5 }); // +500 -> 1500
    });
    await rendered.unmount();
    expect(addWatchTime).toHaveBeenCalledTimes(1);
    expect(addWatchTime).toHaveBeenCalledWith('v1', 1500);
  });

  it('does nothing when the item is not active', async () => {
    const player = new FakePlayer();
    player.playing = true;
    const { rendered } = await setup(false, player);

    await act(async () => {
      player.emit('timeUpdate', { currentTime: 0.5 });
      player.emit('playingChange', { isPlaying: false });
      goBackground();
    });
    await rendered.unmount();
    expect(addWatchTime).not.toHaveBeenCalled();
  });
});

describe('useWatchTracker rate compensation (V-09 — hold-boost 3x/4x)', () => {
  it('counts 2.0 s media deltas at 4x (2000/4 = 500 <= 1500 ceiling) and adds the FULL media time', async () => {
    const player = new FakePlayer();
    player.playing = true;
    player.playbackRate = 4; // 2x base + hold boost
    const { rendered } = await setup(true, player);

    await act(async () => {
      // At 4x a 0.5 s wall tick advances 2.0 s of media time: the raw delta
      // (2000) used to be rejected as a seek, so NOTHING ever counted and a
      // fully-watched video stayed is_seen = 0.
      player.emit('timeUpdate', { currentTime: 2.0 }); // +2000 media ms
      player.emit('timeUpdate', { currentTime: 4.0 }); // +2000
      player.emit('timeUpdate', { currentTime: 6.0 }); // +2000
    });
    await act(async () => {
      player.emit('playingChange', { isPlaying: false }); // flush
    });
    // The full media time counts (duration-based seen threshold).
    expect(addWatchTime).toHaveBeenCalledWith('v1', 6000);
    await rendered.unmount();
  });

  it('still rejects REAL seeks while boosted (a 10 s jump at 4x = 2.5 s normalized > ceiling)', async () => {
    const player = new FakePlayer();
    player.playing = true;
    player.playbackRate = 4;
    const { rendered } = await setup(true, player);

    await act(async () => {
      player.emit('timeUpdate', { currentTime: 0.5 }); // +500 -> counts
      player.emit('timeUpdate', { currentTime: 10.5 }); // +10000 -> seek, skipped
    });
    await act(async () => {
      player.emit('playingChange', { isPlaying: false }); // flush
    });
    expect(addWatchTime).toHaveBeenCalledWith('v1', 500);
    await rendered.unmount();
  });

  it('treats a missing playbackRate as 1x (defensive: pre-SDK players / stubs)', async () => {
    const player = new FakePlayer();
    player.playing = true;
    (player as unknown as { playbackRate?: number }).playbackRate = undefined;
    const { rendered } = await setup(true, player);

    await act(async () => {
      player.emit('timeUpdate', { currentTime: 0.5 }); // +500 at 1x -> counts
      player.emit('timeUpdate', { currentTime: 2.5 }); // +2000 at 1x -> seek, skipped
    });
    await act(async () => {
      player.emit('playingChange', { isPlaying: false });
    });
    expect(addWatchTime).toHaveBeenCalledWith('v1', 500);
    await rendered.unmount();
  });
});
