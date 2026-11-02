import { render } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { GestureType } from 'react-native-gesture-handler';
import { PowerGestureLayer } from '../features/feed/PowerGestureLayer';
import { createFeedStore, FeedStoreContext } from '../state/feedStore';
import { useGestureOverlayStore } from '../state/gestureOverlayStore';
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
jest.mock('../ui/Icon', () => ({ Icon: () => null }));

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fake: true })),
  getDb: jest.fn(async () => ({ __fake: true })),
  resetDatabaseSingleton: jest.fn(),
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
  const edgeRef = { current: undefined as GestureType | undefined };
  await render(
    <FeedStoreContext.Provider value={store}>
      <PowerGestureLayer players={players} edgeRef={edgeRef}>
        <Text>feed</Text>
      </PowerGestureLayer>
    </FeedStoreContext.Provider>,
  );
  return { store, players, edgeRef };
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
