import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import type { VideoPlayer } from 'expo-video';
import { Gesture, GestureDetector, type GestureType } from 'react-native-gesture-handler';
import { runOnJS, useSharedValue } from 'react-native-reanimated';
import { VolumeManager } from 'react-native-volume-manager';
import {
  getBrightnessAsync,
  getSystemBrightnessAsync,
  setBrightnessAsync,
} from 'expo-brightness';
import {
  SCRUB_COMMIT_WALL_MIN_MS,
  SEEK_RTL,
  holdRate,
  scrubCommitDeltaMs,
  scrubToleranceSec,
  seekSpanMs,
  seekTargetMs,
  smoothScrubMs,
} from '@/domain/seekGestures';
import { canBeginHoldBoost, canBeginSeekDrag, isCurrentEdgeRead } from '@/domain/gestureGates';
import { effectivePlaybackRate } from '@/domain/playbackRate';
import { useFeedStore, useFeedStoreInstance } from '@/state/feedStore';
import { useLibraryStore } from '@/state/libraryStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { useGestureOverlayStore } from '@/state/gestureOverlayStore';
import { useLockStore } from '@/state/lockStore';
import { hapticSelect } from '@/ui/haptics';
import { Icon } from '@/ui/Icon';
import { playerColors as colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';
import { useAccent } from '@/ui/useAccent';
import { SeekBubble } from './SeekBubble';
import type { PlayerRegistry } from './types';

/**
 * v3.6 — the feed-level POWER GESTURE layer (hold-to-boost / horizontal seek
 * / edge brightness+volume), hoisted OUT of the per-item ZoomableVideo.
 *
 * Why the move (the v3.5 field report: "2x never triggers, brightness and
 * volume do nothing at all"):
 *
 * 1. HOLD NEVER FIRED. The old tree composed the power gestures as
 *    Exclusive(seek, edgeDrag, longPress). RNGH's Exclusive is ORDERED —
 *    every gesture waits for the ones BEFORE it to fail ("Every group gets
 *    to wait for all groups before it", gestureComposition.ts). A still
 *    finger never fails the seek pan (it just sits in BEGAN), so the
 *    long-press could never activate anywhere on the screen. Here the hold
 *    is OUTSIDE the drags' Exclusive chain (plain Simultaneous) and only
 *    cross-blocks them through refs, so a still press boosts the moment
 *    HOLD_MIN_DURATION_MS elapses.
 *
 * 2. EDGE DRAGS LOST EVERY RACE. The gestures lived INSIDE the FlatList
 *    items; a vertical edge drag had to round-trip to the JS thread before
 *    it could activate, and the native pager ScrollView intercepted the
 *    touch first (child handlers then get ACTION_CANCEL → the overlay never
 *    appeared). Now the pager is RNGH's LegacyFlatList and its scroll
 *    handler WAITS for this layer's edge gesture (waitFor). While an
 *    edge-zone touch is pending the pager is blocked NATIVELY, so even the
 *    JS-thread activation always wins the race — no worklets needed.
 *
 * 3. One layer instead of one per item: the gestures drive the ACTIVE
 *    player through the screen's player registry, so inactive neighbors no
 *    longer build three dead gesture trees each, and the overlays (seek
 *    bubble, 2x pill, edge bar) render exactly once per feed.
 *
 * Tap windows: the item-level single tap must give up BEFORE the hold can
 * fire (ZoomableVideo taps use maxDuration 220 < HOLD 270), otherwise a
 * 250 ms press would both flash the boost and toggle play/pause.
 *
 * v4.0 — SCROLL FIRST. The v3.6 layer still taxed every swipe:
 *
 * 1. THE ZONES WERE HUGE. 22% per side = 44% of the screen width: nearly
 *    half of all vertical swipes started inside a slider zone and got
 *    hijacked by brightness/volume instead of paging the feed. The zones
 *    are now a thin strip (8% of the width, capped at 34 dp) — the middle
 *    84%+ of the screen scrolls perfectly, the sliders stay one deliberate
 *    edge drag away (the classic MX/VLC convention).
 *
 * 2. THE ZONE DECISION RAN ON THE JS THREAD. The edge Pan used
 *    manualActivation + runOnJS(true): the pager natively WAITS for it
 *    (waitFor), and the fail/activate decision had to round-trip to JS —
 *    so EVERY touch in the feed (even dead-center) delayed the scroll
 *    start by a JS hop, worse while video re-renders kept JS busy. The
 *    touch bookkeeping now runs as WORKLETS on the UI thread: a
 *    middle-zone touch fails in the SAME FRAME, natively, and the pager
 *    starts scrolling with zero added latency. Only the effects (overlay
 *    state, store, volume/brightness writes) hop to JS via runOnJS, and
 *    only once a drag has actually activated.
 */

/** Hold: YouTube-like press-and-hold boost. 270 ms — after the tap window. */
export const HOLD_MIN_DURATION_MS = 270;
/** Generous in POINTS (density-independent): a resting finger survives. */
const HOLD_MAX_DISTANCE = 60;

const SEEK_ACTIVATE_OFFSET_X = 15;
const SEEK_FAIL_OFFSET_Y = 20;
/** Bubble + bar refresh during a scrub: 16 ms (~60 Hz; was 40 ms). The bar glides between updates. (old note: 40 ms (~25 Hz) — the old 80 ms made the
 *  time readout visibly step while the finger moved. The store update only
 *  re-renders the tiny SeekBubble leaf, so the faster cadence is free. */
const SEEK_UPDATE_INTERVAL_MS = 16;

/** v4.0 — the edge zones are a THIN strip now (see the header): 8% of the
 * width, never wider than 34 dp. Scrolling owns the rest of the screen. */
const EDGE_ZONE_FRACTION = 0.08;
const EDGE_ZONE_MAX_DP = 34;
const EDGE_ACTIVATION_DY = 12;
/** How soon a horizontal drag at the edge is released to the seek gesture. */
const EDGE_HORIZONTAL_ESCAPE = 18;
const EDGE_APPLY_INTERVAL_MS = 70;
/** Never fully black — 2% keeps the UI visible at "zero" brightness. */
const BRIGHTNESS_MIN = 0.02;
const EDGE_TRACK_HEIGHT = 190;

function nowMs(): number {
  return Date.now();
}

type EdgeMode = 'brightness' | 'volume';

type PowerGestureLayerProps = {
  /** The screen-local player registry (FeedScreen owns it). */
  players: PlayerRegistry;
  /** FeedList's ref to the edge gesture — the pager's scroll waits for it. */
  edgeRef: RefObject<GestureType | undefined>;
  children: ReactNode;
};

export function PowerGestureLayer({
  players,
  edgeRef,
  children,
}: PowerGestureLayerProps): React.JSX.Element {
  const store = useFeedStoreInstance();
  const activeIndex = useFeedStore((s) => s.activeIndex);
  const edgeGesturesEnabled = useSettingsStore((s) => s.edgeGesturesEnabled);
  const locked = useLockStore((s) => s.locked);
  // The touch lock (8.0.1): while on, no drag, seek or hold may start.
  const touchLocked = useUiStore((s) => s.touchLocked);
  const accent = useAccent();

  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [edgeMode, setEdgeMode] = useState<EdgeMode | null>(null);
  const edgeFill = useRef(new Animated.Value(0)).current;

  // v4.0 — the cross-gesture flags mirrored into shared values so the
  // UI-thread edge worklet can see them (the seek/hold callbacks below run
  // on JS and also write these; plain refs are invisible to worklets).
  const holdActiveSv = useSharedValue(false);
  const seekActiveSv = useSharedValue(false);
  const edgeStartXSv = useSharedValue(0);
  const edgeStartYSv = useSharedValue(0);
  /** 0 = none, 1 = brightness, 2 = volume (worklet-readable). */
  const edgeModeSv = useSharedValue(0);
  /** Worklet-side latch: 1 once activate() has been issued — touch events
   * keep flowing after ACTIVATE and the state manager must not be poked
   * again (defensive; native ignores redundant transitions, this makes the
   * intent explicit and free). */
  const edgeActivatedSv = useSharedValue(false);

  const getActivePlayer = useCallback((): VideoPlayer | null => {
    return players.get(store.getState().activeIndex) ?? null;
  }, [players, store]);

  /** The active video's effective rate (its own pick or the global default). */
  const activeEffectiveRate = useCallback((): number => {
    const id = store.getState().queue[store.getState().activeIndex];
    const video = id ? useLibraryStore.getState().videos.get(id) : undefined;
    if (!video) {
      return 1;
    }
    return effectivePlaybackRate(
      video.playback_rate,
      video.playback_rate_custom,
      useSettingsStore.getState().defaultSpeed,
    );
  }, [store]);

  // ---- mutual-exclusion bookkeeping (plain refs — everything runs on JS) ----
  const holdBegunRef = useRef(false);
  const seekBegunRef = useRef(false);
  const seekStartMsRef = useRef(0);
  const seekDurationMsRef = useRef(0);
  const seekSpanRef = useRef(0);
  const seekWasPlayingRef = useRef(false);
  const seekLastCommitMsRef = useRef(0);
  const seekLastCommitWallMsRef = useRef(0);
  const seekLastTargetRef = useRef(0);
  const seekLastRawRef = useRef(0);
  const seekLastUpdateWallMsRef = useRef(0);

  const edgeModeRef = useRef<EdgeMode | null>(null);
  const edgeBegunRef = useRef(false);
  const edgeBaseValueRef = useRef<number | null>(null);
  const edgeHeightRef = useRef(0);
  const edgeLastApplyWallMsRef = useRef(0);
  const edgeLastValueRef = useRef(0);
  const edgeBuzzedRef = useRef(false);
  // v6.10.x (V-07) — monotonic counter for the async base reads: a read
  // from a PREVIOUS drag must never write the live drag's baseline.
  const edgeSeqRef = useRef(0);

  // Leaving the active slot mid-gesture (queue rebuild, delete, hide) must
  // not leak a frozen pager or a stale bubble — the per-item handlers that
  // used to guarantee the terminal callback are gone.
  // v6.10.x (V-07) — the EDGE drag now resets here too: its mode/base refs
  // used to survive an active-index change, so a late onEdgeMove kept
  // writing system brightness/volume with a dead baseline.
  useEffect(() => {
    useGestureOverlayStore.getState().setSeek(null);
    useGestureOverlayStore.getState().setHold(null);
    holdBegunRef.current = false;
    holdActiveSv.value = false;
    seekBegunRef.current = false;
    seekActiveSv.value = false;
    edgeModeRef.current = null;
    edgeBegunRef.current = false;
    edgeBaseValueRef.current = null;
    edgeSeqRef.current += 1; // cancel any in-flight base read
    edgeFill.setValue(0);
    setEdgeMode(null);
    store.getState().setScrollEnabled(true);
    // Deps note: the shared values are MUTABLE BOXES this effect only writes
    // (never reads) — they must stay OUT of the deps. In production they are
    // stable per component anyway, but the jest reanimated stub hands back a
    // fresh object every render, which would re-run this reset on every
    // re-render and cancel legitimate in-flight edge reads (V-07).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, store]);

  // 8.0.1 — turning the touch lock on mid-gesture must not leave a boost, a
  // seek bubble, a frozen pager or an edge drag half-alive. RNGH finalizes a
  // gesture that gets disabled, but this does not rely on it.
  useEffect(() => {
    if (!touchLocked) {
      return;
    }
    const wasHold = holdBegunRef.current;
    const wasSeek = seekBegunRef.current;
    const wasEdge = edgeBegunRef.current;
    if (!wasHold && !wasSeek && !wasEdge) {
      return; // nothing in flight: leave the pager and the overlays alone
    }
    const player = getActivePlayer();
    if (wasHold && player) {
      player.playbackRate = activeEffectiveRate();
    }
    if (wasSeek && player) {
      player.scrubbingModeOptions = { scrubbingModeEnabled: false };
      player.seekTolerance = { toleranceBefore: 0, toleranceAfter: 0 };
      player.currentTime = seekLastRawRef.current / 1000;
      if (seekWasPlayingRef.current) {
        void player.play();
      }
    }
    holdBegunRef.current = false;
    holdActiveSv.value = false;
    seekBegunRef.current = false;
    seekActiveSv.value = false;
    edgeModeRef.current = null;
    edgeBegunRef.current = false;
    edgeBaseValueRef.current = null;
    edgeSeqRef.current += 1;
    edgeFill.setValue(0);
    setEdgeMode(null);
    useGestureOverlayStore.getState().setHold(null);
    useGestureOverlayStore.getState().setSeek(null);
    // A zoomed surface keeps owning the pager (it froze it on purpose).
    if (!useGestureOverlayStore.getState().isZoomed) {
      store.getState().setScrollEnabled(true);
    }
    // Shared values and refs are write-only mutable boxes here (see above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touchLocked]);

  // ---- hold-to-boost ----
  const longPress = useMemo(
    () =>
      Gesture.LongPress()
        .enabled(!touchLocked)
        .runOnJS(true)
        .minDuration(HOLD_MIN_DURATION_MS)
        .maxDistance(HOLD_MAX_DISTANCE)
        .numberOfPointers(1)
        .shouldCancelWhenOutside(false)
        .onStart(() => {
          // v6.10.x (V-05) — zoomed surfaces own their touches: a pinch or a
          // zoom-pan must never become a 2x/3x/4x boost.
          if (
            !canBeginHoldBoost(
              edgeBegunRef.current,
              seekBegunRef.current,
              useGestureOverlayStore.getState().isZoomed,
            )
          ) {
            return;
          }
          const player = getActivePlayer();
          if (!player || !player.playing || locked) {
            return; // holding a paused video must not promise 2x
          }
          const rate = holdRate(activeEffectiveRate());
          player.playbackRate = rate;
          useGestureOverlayStore.getState().setHold(rate);
          holdBegunRef.current = true;
          holdActiveSv.value = true; // visible to the edge worklet
          store.getState().setScrollEnabled(false);
          hapticSelect();
        })
        .onFinalize(() => {
          // Fires on release AND cancellation — exactly-once cleanup.
          if (holdBegunRef.current) {
            holdBegunRef.current = false;
            holdActiveSv.value = false;
            useGestureOverlayStore.getState().setHold(null);
            const player = getActivePlayer();
            if (player) {
              player.playbackRate = activeEffectiveRate();
            }
          }
          if (!seekBegunRef.current && !edgeBegunRef.current) {
            store.getState().setScrollEnabled(true);
          }
        }),
    [getActivePlayer, activeEffectiveRate, locked, store, holdActiveSv, touchLocked],
  );

  // ---- horizontal seek (RTL: toward the physical LEFT seeks FORWARD) ----
  const seek = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!touchLocked)
        .runOnJS(true)
        // v6.10.x (V-05) — a two-finger touch is a pinch, never a scrub:
        // without the cap the second finger of a pinch could activate the
        // seek and pause the video mid-zoom.
        .maxPointers(1)
        .activeOffsetX([-SEEK_ACTIVATE_OFFSET_X, SEEK_ACTIVATE_OFFSET_X])
        .failOffsetY([-SEEK_FAIL_OFFSET_Y, SEEK_FAIL_OFFSET_Y])
        .onStart(() => {
          // v6.10.x (V-05) — while the surface is zoomed a horizontal drag
          // pans the frame; the scrub must stay dormant (and a boost owns
          // the touch anyway).
          if (
            !canBeginSeekDrag(
              holdBegunRef.current,
              useGestureOverlayStore.getState().isZoomed,
            )
          ) {
            return;
          }
          const player = getActivePlayer();
          if (!player) {
            return;
          }
          const durationMs =
            Number.isFinite(player.duration) && player.duration > 0 ? player.duration * 1000 : 0;
          const span = seekSpanMs(durationMs);
          if (span <= 0) {
            return; // no trustworthy duration — the drag stays a no-op
          }
          seekBegunRef.current = true;
          seekActiveSv.value = true; // visible to the edge worklet
          seekStartMsRef.current = Math.max(0, player.currentTime * 1000);
          seekDurationMsRef.current = durationMs;
          seekSpanRef.current = span;
          seekLastTargetRef.current = seekStartMsRef.current;
          seekLastRawRef.current = seekStartMsRef.current;
          seekLastCommitMsRef.current = seekStartMsRef.current;
          seekLastCommitWallMsRef.current = nowMs();
          seekLastUpdateWallMsRef.current = 0;
          seekWasPlayingRef.current = player.playing;
          player.pause();
          // Scrubbing mode + a loose tolerance: the native player drops stale
          // seeks and lands on a near frame fast. Release seeks exactly.
          player.seekTolerance = {
            toleranceBefore: scrubToleranceSec(durationMs),
            toleranceAfter: scrubToleranceSec(durationMs),
          };
          player.scrubbingModeOptions = { scrubbingModeEnabled: true }; // scrubbing is not watching — the tracker sees no time
          store.getState().setScrollEnabled(false); // a diagonal drag must not flip the video
          useGestureOverlayStore.getState().setSeek({
            fromMs: seekStartMsRef.current,
            targetMs: seekStartMsRef.current,
          });
        })
        .onUpdate((event) => {
          if (!seekBegunRef.current) {
            return;
          }
          const player = getActivePlayer();
          if (!player) {
            return;
          }
          const raw = seekTargetMs(
            seekStartMsRef.current,
            event.translationX,
            containerSize.width,
            seekDurationMsRef.current,
            seekSpanRef.current,
            SEEK_RTL,
          );
          seekLastRawRef.current = raw; // release lands on the finger, not the eased value
          const target = smoothScrubMs(seekLastTargetRef.current, raw);
          const changed = target !== seekLastTargetRef.current;
          seekLastTargetRef.current = target;
          const now = nowMs();
          if (changed && now - seekLastUpdateWallMsRef.current >= SEEK_UPDATE_INTERVAL_MS) {
            seekLastUpdateWallMsRef.current = now;
            const state = useGestureOverlayStore.getState();
            if (state.seek) {
              state.setSeek({ fromMs: state.seek.fromMs, targetMs: target });
            }
          }
          if (
            Math.abs(target - seekLastCommitMsRef.current) >=
              scrubCommitDeltaMs(seekDurationMsRef.current) &&
            now - seekLastCommitWallMsRef.current >= SCRUB_COMMIT_WALL_MIN_MS
          ) {
            seekLastCommitMsRef.current = target;
            seekLastCommitWallMsRef.current = now;
            player.currentTime = target / 1000; // live frame preview
          }
        })
        .onFinalize(() => {
          if (!seekBegunRef.current) {
            return; // failed before activation — nothing to clean up
          }
          seekBegunRef.current = false;
          seekActiveSv.value = false;
          const player = getActivePlayer();
          if (player) {
            player.scrubbingModeOptions = { scrubbingModeEnabled: false };
            player.seekTolerance = { toleranceBefore: 0, toleranceAfter: 0 };
            player.currentTime = seekLastRawRef.current / 1000;
            if (seekWasPlayingRef.current) {
              void player.play();
            }
          }
          store.getState().setScrollEnabled(true);
          useGestureOverlayStore.getState().setSeek(null);
        }),
    [getActivePlayer, store, containerSize.width, seekActiveSv, touchLocked],
  );

  // ---- edge drag: brightness (left) / volume (right) ----
  const readEdgeBase = useCallback(async (mode: EdgeMode): Promise<void> => {
    // v6.10.x (V-07) — claim the sequence FIRST: a read from a previous,
    // already-finalized drag resolving late must never write this one's
    // baseline (the old code let the LAST resolution win, whatever drag
    // it belonged to).
    const seq = ++edgeSeqRef.current;
    edgeBaseValueRef.current = null;
    try {
      if (mode === 'volume') {
        const v = await VolumeManager.getVolume();
        if (isCurrentEdgeRead(seq, edgeSeqRef.current)) {
          edgeBaseValueRef.current = typeof v === 'number' ? v : v.volume;
        }
      } else {
        let v = await getBrightnessAsync();
        if (v == null || v < 0) {
          v = await getSystemBrightnessAsync(); // -1 window value = "follow system"
        }
        if (isCurrentEdgeRead(seq, edgeSeqRef.current)) {
          edgeBaseValueRef.current = Math.min(1, Math.max(0, v));
        }
      }
    } catch {
      if (isCurrentEdgeRead(seq, edgeSeqRef.current)) {
        edgeBaseValueRef.current = 0.5;
      }
    }
  }, []);

  const applyEdgeValue = useCallback((mode: EdgeMode, value: number): void => {
    if (mode === 'volume') {
      void VolumeManager.setVolume(value, { showUI: false, playSound: false }).catch(() => {});
      // The v3.1 audio policy: deliberately touching the volume releases the
      // session mute (dragging up = "I want sound").
      if (value > 0 && useSettingsStore.getState().muted) {
        void useSettingsStore.getState().setMuted(false);
      }
    } else {
      void setBrightnessAsync(value).catch(() => {});
    }
  }, []);

  // v4.0 — the JS-side effects of the edge drag, invoked from the UI-thread
  // worklet via runOnJS. Stable callbacks only; the worklet never rebuilds
  // because of them.
  const onEdgeActivated = useCallback(
    (modeNumber: number) => {
      const mode: EdgeMode | null = modeNumber === 1 ? 'brightness' : modeNumber === 2 ? 'volume' : null;
      if (!mode) {
        return;
      }
      edgeModeRef.current = mode;
      edgeBegunRef.current = true;
      edgeHeightRef.current = containerSize.height;
      edgeLastApplyWallMsRef.current = 0;
      // Deep-audit P1-3 — re-arm the limit buzz per drag: the latch used to
      // stay true after the FIRST 0%/100% hit, silencing the haptic for the
      // rest of the session.
      edgeBuzzedRef.current = false;
      edgeLastValueRef.current = edgeBaseValueRef.current ?? 0.5;
      setEdgeMode(mode);
      store.getState().setScrollEnabled(false); // a diagonal drag must not flip the video
      void readEdgeBase(mode);
    },
    [containerSize.height, readEdgeBase, store],
  );

  const onEdgeMove = useCallback(
    (translationY: number) => {
      const mode = edgeModeRef.current;
      if (!mode || edgeBaseValueRef.current == null || edgeHeightRef.current <= 0) {
        return; // base not loaded yet — this drag stays visual-only
      }
      // Full-height drag = full 0..1 range; dragging UP increases.
      const delta = -translationY / edgeHeightRef.current;
      const min = mode === 'brightness' ? BRIGHTNESS_MIN : 0;
      const value = Math.min(1, Math.max(min, edgeBaseValueRef.current + delta));
      edgeLastValueRef.current = value;
      edgeFill.setValue(value);
      const atExtreme = value <= min + 0.001 || value >= 0.999;
      if (atExtreme && !edgeBuzzedRef.current) {
        edgeBuzzedRef.current = true;
        hapticSelect();
      } else if (!atExtreme) {
        // Deep-audit P1-3 — the finger LEFT the limit: the next hit buzzes
        // again (previously only the first arrival of the whole session did).
        edgeBuzzedRef.current = false;
      }
      const now = nowMs();
      if (now - edgeLastApplyWallMsRef.current >= EDGE_APPLY_INTERVAL_MS) {
        edgeLastApplyWallMsRef.current = now;
        applyEdgeValue(mode, value);
      }
    },
    [applyEdgeValue, edgeFill],
  );

  const onEdgeFinalized = useCallback(() => {
    if (edgeBegunRef.current) {
      const mode = edgeModeRef.current;
      if (mode && edgeBaseValueRef.current != null) {
        // Commit the final value (the throttle may have skipped it) — but
        // ONLY when the base value had actually loaded. A very fast swipe
        // that finalized before readEdgeBase() resolved used to slam the
        // system volume/brightness to the 0.5 placeholder (deep-audit P0-3).
        applyEdgeValue(mode, edgeLastValueRef.current);
      }
      store.getState().setScrollEnabled(true);
      edgeBegunRef.current = false;
    }
    // v6.10.x (V-07) — invalidate any still-in-flight base read from the
    // drag that just ended: its late resolution belongs to nobody.
    edgeSeqRef.current += 1;
    edgeModeRef.current = null;
    edgeBaseValueRef.current = null;
    edgeFill.setValue(0);
    setEdgeMode(null);
  }, [applyEdgeValue, edgeFill, store]);

  // v4.0 — the zone/activation decisions run as WORKLETS on the UI thread
  // (no runOnJS on this gesture!). The pager natively waits for this gesture,
  // so a same-frame native fail() is what keeps the scroll latency at zero.
  // The width/zone are captured as plain numbers — the gesture is rebuilt
  // whenever containerSize changes, so the worklet always sees fresh values.
  const edgeDrag = useMemo(() => {
    const width = containerSize.width;
    const zone = width > 0 ? Math.min(width * EDGE_ZONE_FRACTION, EDGE_ZONE_MAX_DP) : 0;
    return (
      Gesture.Pan()
        .enabled(edgeGesturesEnabled && !touchLocked)
        .manualActivation(true)
        .withRef(edgeRef as { current: GestureType | undefined })
        .onTouchesDown((event, stateManager) => {
          const touch = event.allTouches[0];
          if (!touch || width <= 0) {
            stateManager.fail();
            return;
          }
          edgeStartXSv.value = touch.x;
          edgeStartYSv.value = touch.y;
          edgeActivatedSv.value = false;
          let mode = 0;
          if (touch.x < zone) {
            mode = 1; // brightness — physical left edge
          } else if (touch.x > width - zone) {
            mode = 2; // volume — physical right edge
          }
          edgeModeSv.value = mode;
          if (mode === 0 || holdActiveSv.value || seekActiveSv.value) {
            stateManager.fail(); // middle zone or another power gesture owns this touch
          }
        })
        .onTouchesMove((event, stateManager) => {
          if (edgeActivatedSv.value) {
            return; // already ACTIVE — the drag's effects run via onUpdate
          }
          const mode = edgeModeSv.value;
          const touch = event.allTouches[0];
          if (!mode || !touch) {
            return;
          }
          if (holdActiveSv.value || seekActiveSv.value) {
            stateManager.fail();
            return;
          }
          const dx = touch.x - edgeStartXSv.value;
          const dy = touch.y - edgeStartYSv.value;
          if (Math.abs(dx) > EDGE_HORIZONTAL_ESCAPE && Math.abs(dx) > Math.abs(dy)) {
            stateManager.fail(); // a horizontal drag — the seek gesture owns it
            return;
          }
          if (Math.abs(dy) >= EDGE_ACTIVATION_DY) {
            edgeActivatedSv.value = true;
            stateManager.activate();
          }
        })
        .onStart(() => {
          runOnJS(onEdgeActivated)(edgeModeSv.value);
        })
        .onUpdate((event) => {
          runOnJS(onEdgeMove)(event.translationY);
        })
        .onFinalize(() => {
          runOnJS(onEdgeFinalized)();
        })
    );
  }, [
    edgeRef,
    edgeGesturesEnabled,
    touchLocked,
    containerSize.width,
    onEdgeActivated,
    onEdgeMove,
    onEdgeFinalized,
    edgeStartXSv,
    edgeStartYSv,
    edgeModeSv,
    edgeActivatedSv,
    holdActiveSv,
    seekActiveSv,
  ]);

  // Drags are mutually exclusive: whichever activates first owns the touch
  // (EDGE first — the pager natively waits for it, and a middle-zone touch
  // fails it natively in the same frame so the seek keeps today's feel).
  // The hold lives OUT of this chain (see the header) and cross-blocks via
  // refs/shared values only.
  const drags = useMemo(() => Gesture.Exclusive(edgeDrag, seek), [edgeDrag, seek]);
  const gesture = useMemo(() => Gesture.Simultaneous(drags, longPress), [drags, longPress]);

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={layerStyles.fill}
        collapsable={false}
        testID="power-gesture-root"
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setContainerSize((prev) =>
            prev.width === width && prev.height === height ? prev : { width, height },
          );
        }}
      >
        {children}
        {/* Overlays render exactly once per feed (they used to multiply per
            mounted item — the v3.3 bubble appeared on every neighbor too). */}
        <SeekBubble />
        <HoldPill />
        {edgeMode ? (
          <EdgeControlOverlay mode={edgeMode} fill={edgeFill} accent={accent} />
        ) : null}
      </View>
    </GestureDetector>
  );
}

const layerStyles = StyleSheet.create({
  fill: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
});

/** v3.6 — the "2x" boost pill as an isolated leaf (store-driven). */
function HoldPill(): React.JSX.Element | null {
  const hold = useGestureOverlayStore((s) => s.hold);
  // Deep-audit P2-3 — follow the USER'S accent (the layer's other overlays
  // do); the hardcoded colors.accent ignored the customization.
  const accent = useAccent();
  if (hold == null) {
    return null;
  }
  return (
    <View style={holdStyles.wrap} pointerEvents="none">
      <View style={holdStyles.pill}>
        {/* Fast-forward reads toward the LEFT under RTL: Icon's flipX mirrors
            the (authored right-pointing) glyph only when I18nManager.isRTL
            actually holds, so an LTR locale keeps the original glyph. */}
        <Icon name="play-forward" size={16} color={accent} flipX />
        <Text style={holdStyles.text}>{hold}x</Text>
      </View>
    </View>
  );
}

const holdStyles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: '18%',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  pill: {
    direction: 'ltr', // keep icon-then-rate order stable under the RTL locale
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(18,18,20,0.75)',
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  text: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
  },
});

/** v3.2 — the vertical fill bar + icon shown while an edge drag is live. */
function EdgeControlOverlay({
  mode,
  fill,
  accent,
}: {
  mode: EdgeMode;
  fill: Animated.Value;
  accent: string;
}): React.JSX.Element {
  const height = fill.interpolate({
    inputRange: [0, 1],
    outputRange: [0, EDGE_TRACK_HEIGHT],
  });
  return (
    <Animated.View
      style={[
        edgeStyles.edgeWrap,
        mode === 'volume' ? edgeStyles.edgeRight : edgeStyles.edgeLeft,
      ]}
      pointerEvents="none"
    >
      <View style={edgeStyles.edgeTrack}>
        <Animated.View
          style={[edgeStyles.edgeFillTrack, { height, backgroundColor: accent }]}
        />
      </View>
      <View style={edgeStyles.edgeIcon}>
        <Icon name={mode === 'brightness' ? 'sunny' : 'volume-high'} size={18} color={colors.text} />
      </View>
    </Animated.View>
  );
}

const edgeStyles = StyleSheet.create({
  edgeWrap: {
    position: 'absolute',
    top: '26%',
    height: EDGE_TRACK_HEIGHT + 44,
    width: 30,
    alignItems: 'center',
    gap: 10,
  },
  edgeLeft: {
    left: 10,
  },
  edgeRight: {
    right: 10,
  },
  edgeTrack: {
    width: 4,
    height: EDGE_TRACK_HEIGHT,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.22)',
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  edgeFillTrack: {
    width: 4,
    borderRadius: 2,
  },
  edgeIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(18,18,20,0.75)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
