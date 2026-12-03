import { render, act, cleanup } from '@testing-library/react-native';
import { Text } from 'react-native';
import { PowerGestureLayer } from '../features/feed/PowerGestureLayer';
import { createFeedStore, FeedStoreContext } from '../state/feedStore';
import { useGestureOverlayStore } from '../state/gestureOverlayStore';
import { canBeginHoldBoost, canBeginSeekDrag } from '../domain/gestureGates';
import type { VideoPlayer } from 'expo-video';

/**
 * v3.6 regression — the v3.5 field report:
 * "the long-press 2x never triggers; brightness and volume do nothing".
 *
 * Root cause 1 (hold): the power gestures were composed as
 * Exclusive(seek, hold). RNGH's Exclusive is ORDERED —
 * "Every group gets to wait for all groups before it"
 * (handlers/gestures/gestureComposition.ts) — so the long-press could only
 * activate after the seek pan FAILED, and a still finger never fails a pan.
 * The hold was structurally dead on hardware.
 *
 * These tests render the REAL PowerGestureLayer with a spy on
 * GestureDetector and assert the fixed STRUCTURE, because unit tests could
 * not catch the v3.5 bug: the callbacks were all correct — only the
 * composition was wrong.
 */

// Capture the composed gesture handed to GestureDetector.
let capturedGesture: unknown = null;
jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual('react-native-gesture-handler');
  return {
    ...actual,
    GestureDetector: ({ gesture, children }: { gesture: unknown; children: React.ReactNode }) => {
      capturedGesture = gesture;
      return children;
    },
  };
});

jest.mock('../ui/haptics', () => ({
  hapticLight: jest.fn(),
  hapticSelect: jest.fn(),
  hapticSuccess: jest.fn(),
}));
const mockIconProps: { name?: string; flipX?: boolean }[] = [];
jest.mock('../ui/Icon', () => ({
  Icon: (props: unknown) => {
    mockIconProps.push(props as { name?: string; flipX?: boolean });
    return null;
  },
}));

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fake: true })),
}));

function mockPlayer(): VideoPlayer {
  return {
    loop: false,
    muted: false,
    preservesPitch: true,
    timeUpdateEventInterval: 0,
    playbackRate: 1,
    currentTime: 0,
    duration: 60,
    playing: true,
    videoTrack: null,
    play: jest.fn(),
    pause: jest.fn(),
    release: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    removeListener: jest.fn(),
  } as unknown as VideoPlayer;
}

type ComposedLike = { gestures?: unknown[]; type?: string };

function asComposed(g: unknown): ComposedLike {
  return g as ComposedLike;
}

async function renderLayer() {
  const store = createFeedStore();
  const players = new Map<number, VideoPlayer>([[0, mockPlayer()]]);
  const utils = await render(
    <FeedStoreContext.Provider value={store}>
      <PowerGestureLayer players={players}>
        <Text>feed</Text>
      </PowerGestureLayer>
    </FeedStoreContext.Provider>,
  );
  return { store, players, utils };
}

describe('PowerGestureLayer composition (v3.6 gesture fix)', () => {
  it('keeps the long-press OUTSIDE the seek drag (Simultaneous, not Exclusive)', async () => {
    await renderLayer();
    // gesture = Simultaneous(seek, longPress). The edge drag is gone (v8.1.1),
    // so no Exclusive drag group is left for the pager to wait on.
    const sim = asComposed(capturedGesture);
    expect(Array.isArray(sim.gestures)).toBe(true);
    expect(sim.gestures?.length).toBe(2);
    const [seek, hold] = sim.gestures as unknown[];
    expect(seek).toBeDefined();
    expect(hold).toBeDefined();
    // The hold must NOT be inside a drag group (the v3.5 bug).
    expect(asComposed(seek).gestures).toBeUndefined();
  });

  it('the hold window outlives the tap window (no tap+boost double fire)', async () => {
    // ZoomableVideo's single tap gives up after 220 ms; the hold must fire
    // strictly later or a ~250 ms press both toggles play/pause and boosts.
    const zoomableSource = require('../features/feed/ZoomableVideo') as {
      TAP_MAX_DURATION_MS?: number;
    };
    const powerSource = require('../features/feed/PowerGestureLayer') as {
      HOLD_MIN_DURATION_MS?: number;
    };
    expect(powerSource.HOLD_MIN_DURATION_MS).toBeGreaterThan(220);
    if (zoomableSource.TAP_MAX_DURATION_MS != null) {
      expect(powerSource.HOLD_MIN_DURATION_MS!).toBeGreaterThan(zoomableSource.TAP_MAX_DURATION_MS);
    }
  });

  it('clears the hold pill state through the overlay store', () => {
    const s = useGestureOverlayStore.getState();
    s.setHold(2);
    expect(useGestureOverlayStore.getState().hold).toBe(2);
    s.setHold(null);
    expect(useGestureOverlayStore.getState().hold).toBeNull();
  });
});

/**
 * v6.10.x (تقرير المرحلة 4، V-05) — the zoom gate: while the active surface
 * is zoomed, a horizontal drag pans the frame and a two-finger touch is a
 * pinch; NEITHER may become a seek scrub or a hold-to-boost.
 */
describe('zoom gate (V-05 — seek/hold refuse to start while zoomed)', () => {
  /** The seek pan = Simultaneous(seek, hold).gestures[0]. */
  function seekGestureOf(): { config: { maxPointers?: number }; handlers: Record<string, () => void> } {
    const sim = asComposed(capturedGesture);
    const [seek] = sim.gestures as unknown[];
    return seek as unknown as {
      config: { maxPointers?: number };
      handlers: Record<string, () => void>;
    };
  }

  function holdGestureOf(): { handlers: Record<string, () => void> } {
    const sim = asComposed(capturedGesture);
    const [, hold] = sim.gestures as unknown[];
    return hold as unknown as { handlers: Record<string, () => void> };
  }

  it('the seek pan caps at ONE pointer (a second finger is a pinch, not a scrub)', async () => {
    await renderLayer();
    expect(seekGestureOf().config.maxPointers).toBe(1);
  });

  it('a zoomed surface blocks the seek start — and un-zooming re-enables it', async () => {
    const { players } = await renderLayer();
    const player = players.get(0) as unknown as {
      duration: number;
      currentTime: number;
      playing: boolean;
      pause: jest.Mock;
    };
    player.duration = 60;
    player.currentTime = 10;
    player.playing = true;
    const seek = seekGestureOf();

    useGestureOverlayStore.getState().setZoomed(true);
    await act(async () => {
      seek.handlers.onStart?.();
    });
    expect(useGestureOverlayStore.getState().seek).toBeNull();
    expect(player.pause).not.toHaveBeenCalled();

    useGestureOverlayStore.getState().setZoomed(false);
    await act(async () => {
      seek.handlers.onStart?.();
    });
    expect(useGestureOverlayStore.getState().seek).not.toBeNull();
    expect(player.pause).toHaveBeenCalled();
    // Clean the drag up so later assertions start from a blank slate.
    await act(async () => {
      seek.handlers.onFinalize?.();
    });
    expect(useGestureOverlayStore.getState().seek).toBeNull();
  });

  it('a zoomed surface blocks the hold-to-boost start', async () => {
    const { players } = await renderLayer();
    const player = players.get(0) as unknown as {
      duration: number;
      playing: boolean;
      playbackRate: number;
    };
    player.duration = 60;
    player.playing = true;
    player.playbackRate = 1;
    const hold = holdGestureOf();

    useGestureOverlayStore.getState().setZoomed(true);
    await act(async () => {
      hold.handlers.onStart?.();
    });
    expect(useGestureOverlayStore.getState().hold).toBeNull();
    expect(player.playbackRate).toBe(1);

    useGestureOverlayStore.getState().setZoomed(false);
    await act(async () => {
      hold.handlers.onStart?.();
    });
    expect(useGestureOverlayStore.getState().hold).not.toBeNull();
    await act(async () => {
      hold.handlers.onFinalize?.();
    });
    expect(useGestureOverlayStore.getState().hold).toBeNull();
  });

  it('the pure gates agree (domain gestureGates)', () => {
    expect(canBeginSeekDrag(false, false)).toBe(true);
    expect(canBeginSeekDrag(true, false)).toBe(false); // a boost owns the touch
    expect(canBeginSeekDrag(false, true)).toBe(false); // zoomed
    expect(canBeginHoldBoost(false, false)).toBe(true);
    expect(canBeginHoldBoost(true, false)).toBe(false); // a seek drag owns the touch
    expect(canBeginHoldBoost(false, true)).toBe(false); // zoomed
  });
});

describe('v7.3.3 polish', () => {
  it('passes flipX to the 2x hold pill glyph (Icon mirrors it only under RTL)', async () => {
    mockIconProps.length = 0;
    const { utils } = await renderLayer();
    mockIconProps.length = 0;
    await act(async () => {
      useGestureOverlayStore.getState().setHold(2);
    });
    const forward = mockIconProps.filter((p) => p.name === 'play-forward');
    expect(forward.length).toBeGreaterThan(0);
    expect(forward.every((p) => p.flipX === true)).toBe(true);
    await act(async () => {
      useGestureOverlayStore.getState().setHold(null);
    });
    mockIconProps.length = 0;
    await act(async () => {});
    expect(mockIconProps.filter((p) => p.name === 'play-forward')).toHaveLength(0);
    void utils;
  });
});

describe('touch lock (8.0.1, tested by tests)', () => {
  function gestures(): {
    seek: { config: { enabled?: boolean } };
    hold: { config: { enabled?: boolean }; handlers: Record<string, () => void> };
  } {
    const sim = asComposed(capturedGesture);
    const [seek, hold] = sim.gestures as unknown[];
    return { seek, hold } as never;
  }

  afterEach(async () => {
    const { useUiStore } = require('../state/uiStore') as typeof import('../state/uiStore');
    await act(async () => {
      useUiStore.getState().setTouchLocked(false);
    });
  });

  it('hold and seek are enabled normally and disabled while locked', async () => {
    const { useUiStore } = require('../state/uiStore') as typeof import('../state/uiStore');
    await renderLayer();
    const open = gestures();
    expect(open.hold.config.enabled).not.toBe(false);
    expect(open.seek.config.enabled).not.toBe(false);
    await act(async () => {
      useUiStore.getState().setTouchLocked(true);
    });
    const locked = gestures();
    expect(locked.hold.config.enabled).toBe(false);
    expect(locked.seek.config.enabled).toBe(false);
    await act(async () => {
      useUiStore.getState().setTouchLocked(false);
    });
    expect(gestures().hold.config.enabled).not.toBe(false);
  });

  it('L3: locking in the middle of a hold clears the boost, the pill and the frozen pager', async () => {
    const { useUiStore } = require('../state/uiStore') as typeof import('../state/uiStore');
    const { store, players } = await renderLayer();
    const player = players.get(0) as unknown as { playbackRate: number; playing: boolean };
    player.playing = true;
    store.getState().openFeed({ scope: 'general', orderedIds: ['v1'] });
    await act(async () => {
      gestures().hold.handlers.onStart?.();
    });
    expect(useGestureOverlayStore.getState().hold).not.toBeNull();
    expect(store.getState().scrollEnabled).toBe(false);
    expect(player.playbackRate).toBeGreaterThan(1);
    await act(async () => {
      useUiStore.getState().setTouchLocked(true);
    });
    expect(useGestureOverlayStore.getState().hold).toBeNull();
    expect(store.getState().scrollEnabled).toBe(true);
    expect(player.playbackRate).toBe(1);
  });
});

describe('touch lock mid-gesture: seek, zoom and idle (L5, L7)', () => {
  const { useUiStore } = require('../state/uiStore') as typeof import('../state/uiStore');
  function seekOf(): { handlers: Record<string, () => void> } {
    const sim = asComposed(capturedGesture);
    const [seek] = sim.gestures as unknown[];
    return seek as never;
  }
  afterEach(async () => {
    useGestureOverlayStore.getState().setZoomed(false);
    await act(async () => {
      useUiStore.getState().setTouchLocked(false);
    });
  });

  it('L7 seek: locking mid-scrub clears the bubble, resumes playback, frees the pager', async () => {
    const { store, players } = await renderLayer();
    const player = players.get(0) as unknown as {
      duration: number;
      currentTime: number;
      playing: boolean;
      play: jest.Mock;
      pause: jest.Mock;
      scrubbingModeOptions?: { scrubbingModeEnabled: boolean };
    };
    player.duration = 60;
    player.currentTime = 10;
    player.playing = true;
    store.getState().openFeed({ scope: 'general', orderedIds: ['v1'] });
    await act(async () => {
      seekOf().handlers.onStart?.();
    });
    expect(useGestureOverlayStore.getState().seek).not.toBeNull();
    expect(store.getState().scrollEnabled).toBe(false);
    expect(player.pause).toHaveBeenCalled();
    await act(async () => {
      useUiStore.getState().setTouchLocked(true);
    });
    expect(useGestureOverlayStore.getState().seek).toBeNull();
    expect(store.getState().scrollEnabled).toBe(true);
    expect(player.scrubbingModeOptions).toEqual({ scrubbingModeEnabled: false });
    expect(player.play).toHaveBeenCalled();
  });

  it('L5: with nothing in flight the lock does not touch the pager', async () => {
    const { store } = await renderLayer();
    store.getState().openFeed({ scope: 'general', orderedIds: ['v1'] });
    store.getState().setScrollEnabled(false); // e.g. frozen by something else
    await act(async () => {
      useUiStore.getState().setTouchLocked(true);
    });
    expect(store.getState().scrollEnabled).toBe(false);
  });

  it('L5: a zoomed surface keeps the pager frozen even if a hold was in flight', async () => {
    const { store } = await renderLayer();
    store.getState().openFeed({ scope: 'general', orderedIds: ['v1'] });
    const hold = (asComposed(capturedGesture).gestures as unknown[])[1] as {
      handlers: Record<string, () => void>;
    };
    await act(async () => {
      hold.handlers.onStart?.();
    });
    expect(store.getState().scrollEnabled).toBe(false);
    useGestureOverlayStore.getState().setZoomed(true);
    await act(async () => {
      useUiStore.getState().setTouchLocked(true);
    });
    expect(useGestureOverlayStore.getState().hold).toBeNull();
    expect(store.getState().scrollEnabled).toBe(false);
  });
});
