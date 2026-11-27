import { render, act, cleanup } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { GestureType } from 'react-native-gesture-handler';
import { VolumeManager } from 'react-native-volume-manager';
import { PowerGestureLayer } from '../features/feed/PowerGestureLayer';
import { createFeedStore, FeedStoreContext } from '../state/feedStore';
import { useGestureOverlayStore } from '../state/gestureOverlayStore';
import {
  canBeginHoldBoost,
  canBeginSeekDrag,
  isCurrentEdgeRead,
} from '../domain/gestureGates';
import type { VideoPlayer } from 'expo-video';

/**
 * v3.6 regression — the v3.5 field report:
 * "the long-press 2x never triggers; brightness and volume do nothing".
 *
 * Root cause 1 (hold): the power gestures were composed as
 * Exclusive(seek, edgeDrag, longPress). RNGH's Exclusive is ORDERED —
 * "Every group gets to wait for all groups before it"
 * (handlers/gestures/gestureComposition.ts) — so the long-press could only
 * activate after the seek pan FAILED, and a still finger never fails a pan.
 * The hold was structurally dead on hardware.
 *
 * Root cause 2 (edge): the gestures lived inside the FlatList items, so a
 * vertical edge drag lost the race against the native pager ScrollView
 * (child handlers get ACTION_CANCEL once the scroll intercepts).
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

/** The edge pan = Simultaneous(Exclusive(edge, seek), hold).gestures[0][0]. */
function edgeGestureOf(): { handlers: Record<string, (event?: unknown) => void> } {
  const sim = asComposed(capturedGesture);
  const [drags] = sim.gestures as unknown[];
  const [edge] = asComposed(drags).gestures as unknown[];
  return edge as unknown as { handlers: Record<string, (event?: unknown) => void> };
}

async function renderLayer() {
  const store = createFeedStore();
  const players = new Map<number, VideoPlayer>([[0, mockPlayer()]]);
  const edgeRef = { current: undefined as GestureType | undefined };
  const utils = await render(
    <FeedStoreContext.Provider value={store}>
      <PowerGestureLayer players={players} edgeRef={edgeRef}>
        <Text>feed</Text>
      </PowerGestureLayer>
    </FeedStoreContext.Provider>,
  );
  return { store, players, edgeRef, utils };
}

/** Lay the layer out (the edge zones need a real width) and drive a VOLUME
 *  edge drag through the REAL worklet path: touchesDown in the right-edge
 *  zone → a 20 dp downward move (activates) → onStart/onUpdate/onFinalize. */
async function beginVolumeEdgeDrag(utils: Awaited<ReturnType<typeof render>>) {
  const root = utils.getByTestId('power-gesture-root');
  await act(async () => {
    root.props.onLayout({ nativeEvent: { layout: { width: 360, height: 640 } } });
  });
  const edge = edgeGestureOf();
  const stateManager = { fail: jest.fn(), activate: jest.fn() };
  const fire = (name: string, event?: unknown): void => {
    // The worklet callbacks formally take (event, stateManager); the touch
    // handlers need both, the phase handlers ignore them.
    (edge.handlers[name] as unknown as (...args: unknown[]) => void)?.(
      event,
      stateManager,
    );
  };
  await act(async () => {
    fire('onTouchesDown', { allTouches: [{ x: 355, y: 300 }] });
    fire('onTouchesMove', { allTouches: [{ x: 355, y: 280 }] });
  });
  expect(stateManager.activate).toHaveBeenCalled();
  await act(async () => {
    fire('onStart');
  });
  return edge;
}

describe('PowerGestureLayer composition (v3.6 gesture fix)', () => {
  it('keeps the long-press OUTSIDE the drags\' Exclusive chain', async () => {
    await renderLayer();
    // gesture = Simultaneous(Exclusive(edge, seek), longPress)
    const sim = asComposed(capturedGesture);
    expect(Array.isArray(sim.gestures)).toBe(true);
    const [drags, hold] = sim.gestures as unknown[];
    expect(drags).toBeDefined();
    expect(hold).toBeDefined();
    // The drags group is Exclusive(edgeDrag, seek): exactly two children.
    const dragsComposed = asComposed(drags);
    expect(dragsComposed.gestures?.length).toBe(2);
    // The hold must NOT be inside the Exclusive group (the v3.5 bug).
    expect(dragsComposed.gestures).not.toContain(hold);
  });

  it('puts the edge drag FIRST in the Exclusive group (the pager waits for it)', async () => {
    const { edgeRef } = await renderLayer();
    // The REAL GestureDetector initializes the tree (which populates
    // withRef refs); the spy above skips that, so do it by hand.
    (capturedGesture as { initialize?: () => void }).initialize?.();
    const sim = asComposed(capturedGesture);
    const [drags] = sim.gestures as unknown[];
    const [first] = asComposed(drags).gestures as unknown[];
    // withRef() populated the feed's edge ref with exactly that first child.
    expect(edgeRef.current).toBeDefined();
    expect(first).toBe(edgeRef.current);
  });

  it('v4.0: the edge drag decides on the UI THREAD (zero scroll latency)', async () => {
    // The pager natively WAITS for the edge gesture (waitFor). If its
    // activation logic ever goes back to the JS thread — runOnJS(true) or
    // a non-worklet callback — every touch in the feed pays a JS hop
    // before the scroll may start (the v3.6 "somewhat bad scrolling").
    const { edgeRef } = await renderLayer();
    (capturedGesture as { initialize?: () => void }).initialize?.();
    const edge = edgeRef.current as unknown as {
      config?: { runOnJS?: boolean };
      handlers?: { isWorklet?: boolean[] };
    };
    expect(edge.config?.runOnJS).not.toBe(true);
    // Every registered callback must be a worklet (RNGH runs the gesture on
    // the UI thread only when NONE of them is a plain JS function).
    const isWorklet = edge.handlers?.isWorklet ?? [];
    expect(isWorklet.length).toBeGreaterThan(0);
    expect(isWorklet.includes(false)).toBe(false);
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
  /** The seek pan = Simultaneous(Exclusive(edge, seek), hold).gestures[0][1]. */
  function seekGestureOf(): { config: { maxPointers?: number }; handlers: Record<string, () => void> } {
    const sim = asComposed(capturedGesture);
    const [drags] = sim.gestures as unknown[];
    const [, seek] = asComposed(drags).gestures as unknown[];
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
    expect(canBeginHoldBoost(false, false, false)).toBe(true);
    expect(canBeginHoldBoost(true, false, false)).toBe(false);
    expect(canBeginHoldBoost(false, true, false)).toBe(false);
    expect(canBeginHoldBoost(false, false, true)).toBe(false); // zoomed
    expect(isCurrentEdgeRead(3, 3)).toBe(true);
    expect(isCurrentEdgeRead(3, 4)).toBe(false); // stale read
  });
});

/**
 * v6.10.x (تقرير المرحلة 4، V-07) — the edge-drag race fixes.
 *
 * The base reads (volume/brightness) are async; a drag that finalized used
 * to let its late resolution (or the 0.5 placeholder) poison the NEXT
 * drag's baseline. The volume read is DEFERRED here so each test controls
 * exactly when (and in what order) the reads resolve.
 */
describe('edge drag sequencing (V-07 — stale reads and state resets)', () => {
  let getVolume: jest.Mock;
  let setVolume: jest.Mock;
  let deferreds: Array<(v: { volume: number }) => void>;

  beforeEach(() => {
    getVolume = VolumeManager.getVolume as jest.Mock;
    setVolume = VolumeManager.setVolume as jest.Mock;
    deferreds = [];
    getVolume.mockImplementation(() => new Promise((res) => deferreds.push(res)));
  });

  afterEach(() => {
    // v6.10.x — explicit teardown: the layer's async base reads can outlive
    // the assertions; a dangling tree poisons the NEXT render's act scope.
    cleanup();
    getVolume.mockImplementation(async () => ({ volume: 0.5 }));
  });

  it('a finalize BEFORE the base read resolves applies NOTHING (no 0.5 slam)', async () => {
    const { utils } = await renderLayer();
    setVolume.mockClear();

    // Drag #1 activates on the RIGHT-edge zone (volume) with its read still
    // pending (D1) — finalizing now must NOT slam the system volume to the
    // 0.5 placeholder (deep-audit P0-3, kept green by this regression).
    const edge = await beginVolumeEdgeDrag(utils);
    expect(deferreds.length).toBe(1);
    await act(async () => {
      edge.handlers.onFinalize?.();
    });
    expect(setVolume).not.toHaveBeenCalled();

    // The late resolution belongs to a finalized drag — dropped by the seq
    // guard, so it still applies nothing afterwards.
    deferreds[0]({ volume: 0.5 });
    await act(async () => {});
    expect(setVolume).not.toHaveBeenCalled();
  });

  it('a LATE resolution from a finalized drag never writes the next drag\'s baseline', async () => {
    const { utils } = await renderLayer();

    // Drag #1: activate and finalize while its read (D1) is still pending.
    const edge1 = await beginVolumeEdgeDrag(utils);
    expect(deferreds.length).toBe(1);
    await act(async () => {
      edge1.handlers.onFinalize?.();
    });

    // Drag #2 activates and starts its OWN read (D2). The STALE D1 from
    // the finalized drag #1 is still in flight.
    const edge2 = await beginVolumeEdgeDrag(utils);
    expect(deferreds.length).toBe(2);

    // The FRESH read resolves first (real volume 0.2)…
    deferreds[1]({ volume: 0.2 });
    await act(async () => {});
    // …and THEN the stale drag-#1 read lands (0.9). Pre-fix it overwrote
    // the baseline mid-drag; the seq guard must drop it.
    deferreds[0]({ volume: 0.9 });
    await act(async () => {});

    setVolume.mockClear();
    await act(async () => {
      // Half the track height upward from the FRESH 0.2 base = 0.7.
      edge2.handlers.onUpdate?.({ translationY: -320 });
      edge2.handlers.onFinalize?.();
    });
    const calls = setVolume.mock.calls.map((c) => c[0] as number);
    expect(calls.length).toBeGreaterThan(0);
    for (const value of calls) {
      expect(value).toBeCloseTo(0.7, 5); // NEVER the poisoned 1.0 (0.9 + 0.5)
    }
  });

  it('changing the active video mid-drag clears the edge state (no zombie writes)', async () => {
    const { utils, store } = await renderLayer();

    // A live volume drag: the fresh base loads, a real value applies.
    const edge = await beginVolumeEdgeDrag(utils);
    deferreds[0]({ volume: 0.5 });
    await act(async () => {});
    setVolume.mockClear();
    await act(async () => {
      edge.handlers.onUpdate?.({ translationY: -320 });
    });
    expect(setVolume).toHaveBeenCalled(); // live drag writes

    // The video changes underneath (delete/hide/queue rebuild): the reset
    // must kill the mode so late moves write NOTHING further.
    setVolume.mockClear();
    await act(async () => {
      store.getState().setActiveIndex(1);
    });
    await act(async () => {
      edge.handlers.onUpdate?.({ translationY: -320 });
    });
    expect(setVolume).not.toHaveBeenCalled();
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
    edge: { config: { enabled?: boolean } };
    seek: { config: { enabled?: boolean } };
    hold: { config: { enabled?: boolean }; handlers: Record<string, () => void> };
  } {
    const sim = asComposed(capturedGesture);
    const [drags, hold] = sim.gestures as unknown[];
    const [edge, seek] = asComposed(drags).gestures as unknown[];
    return { edge, seek, hold } as never;
  }

  afterEach(async () => {
    const { useUiStore } = require('../state/uiStore') as typeof import('../state/uiStore');
    await act(async () => {
      useUiStore.getState().setTouchLocked(false);
    });
  });

  it('hold, seek and edge drag are enabled normally and disabled while locked', async () => {
    const { useUiStore } = require('../state/uiStore') as typeof import('../state/uiStore');
    await renderLayer();
    const open = gestures();
    expect(open.hold.config.enabled).not.toBe(false);
    expect(open.seek.config.enabled).not.toBe(false);
    expect(open.edge.config.enabled).not.toBe(false);
    await act(async () => {
      useUiStore.getState().setTouchLocked(true);
    });
    const locked = gestures();
    expect(locked.hold.config.enabled).toBe(false);
    expect(locked.seek.config.enabled).toBe(false);
    expect(locked.edge.config.enabled).toBe(false);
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

describe('touch lock mid-gesture: seek, edge drag, zoom and idle (L5, L7)', () => {
  const { useUiStore } = require('../state/uiStore') as typeof import('../state/uiStore');
  function seekOf(): { handlers: Record<string, () => void> } {
    const sim = asComposed(capturedGesture);
    const [drags] = sim.gestures as unknown[];
    const [, seek] = asComposed(drags).gestures as unknown[];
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

  it('L7 edge drag: locking mid-drag frees the pager', async () => {
    const { store, utils } = await renderLayer();
    store.getState().openFeed({ scope: 'general', orderedIds: ['v1'] });
    await beginVolumeEdgeDrag(utils);
    expect(store.getState().scrollEnabled).toBe(false);
    await act(async () => {
      useUiStore.getState().setTouchLocked(true);
    });
    expect(store.getState().scrollEnabled).toBe(true);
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
