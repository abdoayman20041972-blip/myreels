import { useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { VideoView, type VideoPlayer } from 'expo-video';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { VolumeManager } from 'react-native-volume-manager';
import {
  getBrightnessAsync,
  getSystemBrightnessAsync,
  setBrightnessAsync,
} from 'expo-brightness';
import {
  clampTranslation,
  clampZoom,
} from '@/domain/aspectFit';
import { SEEK_RTL, seekSpanMs, seekTargetMs } from '@/domain/seekGestures';
import { useFeedStore } from '@/state/feedStore';
import { useSettingsStore } from '@/state/settingsStore';
import { hapticSelect } from '@/ui/haptics';
import { Icon } from '@/ui/Icon';
import { colors, feedLayout } from '@/ui/theme';

/**
 * Zoomable video surface (plan 5.11 / 6.2):
 * - single tap = play/pause (parent),
 * - double tap = LIKE at the tap point (Phase 5, parent) — when zoomed,
 *   double tap instead resets the zoom to 1x,
 * - pinch 1x-4x, pan only when zoom > 1 with edge clamping (both axes),
 * - while zoom > 1, vertical feed paging is disabled,
 * - zoom resets on video change.
 *
 * Phase 5 changed the double-tap gesture from zoom-toggle to like: it is
 * the interaction every reels app user expects, and pinch-zoom stays
 * fully available for magnification.
 *
 * Phase 6 adds two playback-power gestures (both reported to the parent):
 * - press-and-hold = temporary speed boost (YouTube behavior). The parent
 *   swaps the rate; this layer only reports start/end,
 * - horizontal drag = seek (RTL: dragging toward the physical LEFT seeks
 *   FORWARD — passed to seekTargetMs as SEEK_RTL). This layer OWNS the player
 *   side (pause on begin, live scrub while dragging, resume on end) because
 *   the span and clamping need the container width measured here. Vertical
 *   drags are left to the feed pager (failOffsetY), and paging is disabled
 *   while a seek is active so a diagonal drag cannot flip the video
 *   mid-scrub.
 *
 * v3.2 adds/tunes:
 * - EDGE DRAGS: a vertical drag starting in the LEFT 22% of the screen
 *   adjusts the app-window brightness (expo-brightness, no system permission
 *   — resets when the app closes), the RIGHT 22% adjusts the media volume
 *   (VolumeManager, silent, no system UI). Raising the volume releases the
 *   session mute (the v3.1 audio policy). The middle keeps paging; taps are
 *   untouched. Toggleable in الإعدادات ← الإيماءات.
 * - Hold-boost latency: 300→200 ms to trigger and 15→24 px tolerance, so a
 *   slightly trembling finger no longer silently cancels the 2x boost.
 * - Seek smoothness: the preview bubble and the live scrub commits are
 *   wall-clock throttled (80/120 ms) on top of the media-delta gate — React
 *   re-renders and player seeks no longer fire on every gesture frame.
 *
 * The pan handler is ENABLED only while zoomed and activates on a small offset in
 * EITHER axis. A horizontal-only activation offset (the previous behavior) made
 * vertical panning of a zoomed video impossible, because a pure vertical drag
 * never crossed the horizontal threshold while paging was already disabled.
 */
const ANIM_SPEED = 180;
const PAN_ACTIVATE_OFFSET = 8;
/** v3.2 — 200 ms: the 2x boost engages noticeably faster. v3.4 — 45 px:
 *  a resting finger always survives (micro-drift + scroll-induced relative
 *  motion no longer cancel the hold before it starts); a REAL horizontal
 *  drag still exceeds it, so the seek gesture keeps winning drags. */
const HOLD_MIN_DURATION_MS = 200;
const HOLD_MAX_DISTANCE = 45;
const SEEK_ACTIVATE_OFFSET_X = 15;
const SEEK_FAIL_OFFSET_Y = 20;
/** Live-scrub commit gates: the player seeks only after the target moved
 * this much MEDIA time since the last commit (frame-rate independent) AND
 * this much WALL time passed (v3.2 — two fast flicks within 120 ms must not
 * queue seeks). The final target is always committed on release. */
const SEEK_COMMIT_DELTA_MS = 250;
const SEEK_COMMIT_WALL_MIN_MS = 120;
/** v3.2 — the parent re-renders its whole item per bubble update; 12 Hz is
 * plenty for a text label and stops the 60 Hz re-render storm. */
const SEEK_UPDATE_INTERVAL_MS = 80;

/** Edge-drag zones and dynamics (v3.2). */
const EDGE_ZONE_FRACTION = 0.22;
const EDGE_ACTIVATION_DY = 12;
const EDGE_HORIZONTAL_ESCAPE = 24;
const EDGE_APPLY_INTERVAL_MS = 70;
/** Never fully black — 2% keeps the UI visible at "zero" brightness. */
const BRIGHTNESS_MIN = 0.02;
const EDGE_TRACK_HEIGHT = 190;

/** Date.now() behind a module-scope helper — the react-compiler lint flags
 *  direct impure calls inside render-created gesture closures (they only
 *  ever run on real gestures, never during render). */
function nowMs(): number {
  return Date.now();
}

export type EdgeMode = 'brightness' | 'volume';

type ZoomableVideoProps = {
  player: VideoPlayer | null;
  contentFit: 'cover' | 'contain';
  onSingleTap: () => void;
  /** Phase 5: like at the tap point (view coordinates). Called only when
   *  NOT zoomed; while zoomed the double tap resets the zoom instead. */
  onDoubleTap?: ((x: number, y: number) => void) | null;
  /** Phase 6: hold started (finger down past HOLD_MIN_DURATION_MS). */
  onHoldStart?: (() => void) | null;
  /** Phase 6: hold ended or was cancelled (finger lifted / dragged away /
   *  gesture destroyed). Always eventually follows a started hold. */
  onHoldEnd?: (() => void) | null;
  /** Phase 6: a seek drag began (player already paused by this layer). */
  onSeekStart?: ((startMs: number) => void) | null;
  /** Phase 6: live target while dragging (already applied to the player). */
  onSeekUpdate?: ((targetMs: number) => void) | null;
  /** Phase 6: drag ended — the final target was committed. */
  onSeekEnd?: ((targetMs: number) => void) | null;
  videoKey: string;
  viewRef?: Ref<VideoView>;
  style?: StyleProp<ViewStyle>;
  /** v3.2 — the edge gestures toggle (settings). */
  edgeGesturesEnabled?: boolean;
  /** v3.2 — accent color for the edge fill bar. */
  accentColor?: string;
};

export function ZoomableVideo({
  player,
  contentFit,
  onSingleTap,
  onDoubleTap,
  onHoldStart,
  onHoldEnd,
  onSeekStart,
  onSeekUpdate,
  onSeekEnd,
  videoKey,
  viewRef,
  style,
  edgeGesturesEnabled = true,
  accentColor = colors.accent,
}: ZoomableVideoProps): React.JSX.Element {
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [isZoomed, setIsZoomed] = useState(false);
  /** v3.2 — which edge control is live (null = none). Value itself is driven
   *  by an Animated.Value so per-frame updates never re-render React. */
  const [edgeMode, setEdgeMode] = useState<EdgeMode | null>(null);
  const scale = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const edgeFill = useRef(new Animated.Value(0)).current;
  const baseRef = useRef({ zoom: 1, x: 0, y: 0 });
  const animRef = useRef({ zoom: 1, x: 0, y: 0 });

  const setScrollEnabled = useFeedStore((s) => s.setScrollEnabled);

  // Phase 6 — gesture bookkeeping refs (callbacks must not fire twice or
  // leak: onFinalize runs on BOTH normal end and cancellation, so each
  // gesture tracks whether it actually began).
  const holdBegunRef = useRef(false);
  const seekBegunRef = useRef(false);
  const seekStartMsRef = useRef(0);
  const seekDurationMsRef = useRef(0);
  const seekSpanRef = useRef(0);
  const seekWasPlayingRef = useRef(false);
  const seekLastCommitMsRef = useRef(0);
  const seekLastCommitWallMsRef = useRef(0);
  const seekLastTargetRef = useRef(0);
  const seekLastUpdateWallMsRef = useRef(0);

  // v3.2 — edge drag bookkeeping.
  const edgeStartRef = useRef({ x: 0, y: 0 });
  const edgeModeRef = useRef<EdgeMode | null>(null);
  /** The gesture actually ACTIVATED (onFinalize also fires on failure — a
   *  failed escape drag must never commit a stale value). */
  const edgeBegunRef = useRef(false);
  const edgeBaseValueRef = useRef<number | null>(null);
  const edgeHeightRef = useRef(0);
  const edgeLastApplyWallMsRef = useRef(0);
  const edgeLastValueRef = useRef(0);
  const edgeBuzzedRef = useRef(false);

  const applyValues = (zoom: number, x: number, y: number) => {
    animRef.current = { zoom, x, y };
    setIsZoomed(zoom > 1.01);
    scale.setValue(zoom);
    translateX.setValue(x);
    translateY.setValue(y);
  };

  const resetZoom = (disableScrollAgain = true) => {
    baseRef.current = { zoom: 1, x: 0, y: 0 };
    Animated.parallel([
      Animated.timing(scale, { toValue: 1, duration: ANIM_SPEED, useNativeDriver: true }),
      Animated.timing(translateX, { toValue: 0, duration: ANIM_SPEED, useNativeDriver: true }),
      Animated.timing(translateY, { toValue: 0, duration: ANIM_SPEED, useNativeDriver: true }),
    ]).start(() => {
      applyValues(1, 0, 0);
    });
    if (disableScrollAgain) {
      setScrollEnabled(true);
    }
  };

  // Zoom resets on video change (plan 5.11).
  useEffect(() => {
    applyValues(1, 0, 0);
    baseRef.current = { zoom: 1, x: 0, y: 0 };
    setScrollEnabled(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoKey]);

  const limits = useMemo(
    () => ({
      x: Math.max(0, ((animRef.current.zoom - 1) * containerSize.width) / 2),
      y: Math.max(0, ((animRef.current.zoom - 1) * containerSize.height) / 2),
    }),
    // Recompute on each render; cheap and always current.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [containerSize.width, containerSize.height, animRef.current.zoom],
  );
  void limits;

  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .onUpdate((event) => {
      const next = clampZoom(baseRef.current.zoom * event.scale);
      const limitX = ((next - 1) * containerSize.width) / 2;
      const limitY = ((next - 1) * containerSize.height) / 2;
      const x = clampTranslation((baseRef.current.x / Math.max(baseRef.current.zoom, 1)) * next, limitX);
      const y = clampTranslation((baseRef.current.y / Math.max(baseRef.current.zoom, 1)) * next, limitY);
      applyValues(next, x, y);
    })
    .onEnd(() => {
      const zoom = animRef.current.zoom;
      baseRef.current = { zoom, x: animRef.current.x, y: animRef.current.y };
      if (zoom <= 1.01) {
        resetZoom();
      } else {
        setScrollEnabled(false);
      }
    });

  const pan = Gesture.Pan()
    .runOnJS(true)
    .enabled(isZoomed)
    .minPointers(1)
    .maxPointers(1)
    .activeOffsetX([-PAN_ACTIVATE_OFFSET, PAN_ACTIVATE_OFFSET])
    .activeOffsetY([-PAN_ACTIVATE_OFFSET, PAN_ACTIVATE_OFFSET])
    .onUpdate((event) => {
      if (animRef.current.zoom <= 1.01) {
        return; // safety: never pan when not zoomed
      }
      const limitX = ((animRef.current.zoom - 1) * containerSize.width) / 2;
      const limitY = ((animRef.current.zoom - 1) * containerSize.height) / 2;
      const x = clampTranslation(baseRef.current.x + event.translationX, limitX);
      const y = clampTranslation(baseRef.current.y + event.translationY, limitY);
      applyValues(animRef.current.zoom, x, y);
    })
    .onEnd(() => {
      if (animRef.current.zoom > 1.01) {
        baseRef.current = { zoom: animRef.current.zoom, x: animRef.current.x, y: animRef.current.y };
      }
    });

  const singleTap = Gesture.Tap()
    .runOnJS(true)
    .maxDuration(280)
    .onEnd(() => {
      onSingleTap();
    });

  const doubleTap = Gesture.Tap()
    .runOnJS(true)
    .numberOfTaps(2)
    // Single tap waits only this long for the second tap (plan 6.2: ~220 ms).
    .maxDelay(feedLayout.tapDoubleWindowMs)
    .onEnd((event) => {
      if (animRef.current.zoom > 1.01) {
        resetZoom();
        return;
      }
      // Phase 5: like at the tap point instead of toggling zoom.
      onDoubleTap?.(event.x, event.y);
    });

  // Phase 6 — press-and-hold speed boost. v3.4 fixes that made the hold
  // fire reliably on hardware:
  // - maxDistance 45 (was 24): micro-drift no longer fails the hold,
  // - shouldCancelWhenOutside(false): a drift past the view edge mid-hold
  //   no longer cancels it,
  // - the feed scroll is FROZEN for the whole hold, so a post-activation
  //   drift can never page the video away mid-boost,
  // - mutual exclusion with the edge drags via plain refs (both gestures
  //   run on the JS thread): an active hold fails a rising edge drag and
  //   an active edge drag blocks the hold from starting.
  const longPress = Gesture.LongPress()
    .runOnJS(true)
    .minDuration(HOLD_MIN_DURATION_MS)
    .maxDistance(HOLD_MAX_DISTANCE)
    .shouldCancelWhenOutside(false)
    .onStart(() => {
      if (edgeBegunRef.current) {
        return; // an edge drag owns this touch
      }
      holdBegunRef.current = true;
      setScrollEnabled(false);
      onHoldStart?.();
    })
    .onFinalize(() => {
      // Fires on release AND on cancellation — exactly-once cleanup.
      if (holdBegunRef.current) {
        holdBegunRef.current = false;
        onHoldEnd?.();
      }
      setScrollEnabled(true);
    });

  // Phase 6 — horizontal drag to seek. Enabled only when NOT zoomed (the
  // zoomed pan owns drags there); vertical-dominant drags fail here and fall
  // through to the feed pager. The player is paused for the whole drag and
  // scrubbed live (throttled), then resumed if it was playing.
  const seek = Gesture.Pan()
    .runOnJS(true)
    .enabled(!isZoomed)
    .activeOffsetX([-SEEK_ACTIVATE_OFFSET_X, SEEK_ACTIVATE_OFFSET_X])
    .failOffsetY([-SEEK_FAIL_OFFSET_Y, SEEK_FAIL_OFFSET_Y])
    .onStart(() => {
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
      seekStartMsRef.current = Math.max(0, player.currentTime * 1000);
      seekDurationMsRef.current = durationMs;
      seekSpanRef.current = span;
      seekLastTargetRef.current = seekStartMsRef.current;
      seekLastCommitMsRef.current = seekStartMsRef.current;
      seekLastCommitWallMsRef.current = nowMs();
      seekLastUpdateWallMsRef.current = 0;
      seekWasPlayingRef.current = player.playing;
      player.pause(); // scrubbing is not watching — the tracker sees no time
      setScrollEnabled(false); // a diagonal drag must not flip the video
      onSeekStart?.(seekStartMsRef.current);
    })
    .onUpdate((event) => {
      if (!seekBegunRef.current || !player) {
        return;
      }
      const target = seekTargetMs(
        seekStartMsRef.current,
        event.translationX,
        containerSize.width,
        seekDurationMsRef.current,
        seekSpanRef.current,
        SEEK_RTL,
      );
      const changed = target !== seekLastTargetRef.current;
      seekLastTargetRef.current = target;
      // v3.2 — bubble updates are wall-clock throttled: the parent re-renders
      // its whole item per update, and 12 Hz is plenty for a moving label.
      const now = nowMs();
      if (changed && now - seekLastUpdateWallMsRef.current >= SEEK_UPDATE_INTERVAL_MS) {
        seekLastUpdateWallMsRef.current = now;
        onSeekUpdate?.(target);
      }
      if (
        Math.abs(target - seekLastCommitMsRef.current) >= SEEK_COMMIT_DELTA_MS &&
        now - seekLastCommitWallMsRef.current >= SEEK_COMMIT_WALL_MIN_MS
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
      if (player) {
        player.currentTime = seekLastTargetRef.current / 1000;
        if (seekWasPlayingRef.current) {
          void player.play();
        }
      }
      setScrollEnabled(true);
      onSeekEnd?.(seekLastTargetRef.current);
    });

  // v3.2 — EDGE DRAG: brightness (left edge) / volume (right edge). Manual
  // activation: the touch's START position picks the zone — the middle fails
  // immediately so the feed pager is untouched — and a vertical movement of
  // EDGE_ACTIVATION_DY activates. A horizontal escape fails it (the seek
  // gesture owns horizontal drags). Taps never move, so play/pause and
  // double-tap-like work everywhere including the edges.
  const readEdgeBase = async (mode: EdgeMode): Promise<void> => {
    edgeBaseValueRef.current = null;
    try {
      if (mode === 'volume') {
        const v = await VolumeManager.getVolume();
        edgeBaseValueRef.current = typeof v === 'number' ? v : v.volume;
      } else {
        let v = await getBrightnessAsync();
        if (v == null || v < 0) {
          v = await getSystemBrightnessAsync(); // -1 window value = "follow system"
        }
        edgeBaseValueRef.current = Math.min(1, Math.max(0, v));
      }
    } catch {
      edgeBaseValueRef.current = mode === 'volume' ? 0.5 : 0.5;
    }
  };

  const applyEdgeValue = (mode: EdgeMode, value: number): void => {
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
  };

  const edgeDrag = Gesture.Pan()
    .runOnJS(true)
    .enabled(!isZoomed && edgeGesturesEnabled)
    .manualActivation(true)
    .onTouchesDown((event, stateManager) => {
      const touch = event.allTouches[0];
      if (!touch || containerSize.width <= 0) {
        stateManager.fail();
        return;
      }
      edgeStartRef.current = { x: touch.x, y: touch.y };
      edgeModeRef.current = null;
      edgeBegunRef.current = false;
      edgeBuzzedRef.current = false;
      const w = containerSize.width;
      if (touch.x < w * EDGE_ZONE_FRACTION) {
        edgeModeRef.current = 'brightness';
      } else if (touch.x > w * (1 - EDGE_ZONE_FRACTION)) {
        edgeModeRef.current = 'volume';
      } else {
        stateManager.fail(); // middle zone — the feed pager owns this touch
      }
    })
    .onTouchesMove((event, stateManager) => {
      const mode = edgeModeRef.current;
      const touch = event.allTouches[0];
      if (!mode || !touch) {
        return;
      }
      if (holdBegunRef.current) {
        stateManager.fail(); // a hold owns this touch — never double-activate
        return;
      }
      const dx = touch.x - edgeStartRef.current.x;
      const dy = touch.y - edgeStartRef.current.y;
      if (Math.abs(dx) > EDGE_HORIZONTAL_ESCAPE && Math.abs(dx) > Math.abs(dy)) {
        stateManager.fail(); // a horizontal drag — the seek gesture owns it
        return;
      }
      if (Math.abs(dy) >= EDGE_ACTIVATION_DY) {
        stateManager.activate();
      }
    })
    .onStart(() => {
      edgeBegunRef.current = true;
      edgeHeightRef.current = containerSize.height;
      edgeLastApplyWallMsRef.current = 0;
      edgeLastValueRef.current = edgeBaseValueRef.current ?? 0.5;
      setEdgeMode(edgeModeRef.current);
      setScrollEnabled(false); // a diagonal drag must not flip the video
      void readEdgeBase(edgeModeRef.current ?? 'volume');
    })
    .onUpdate((event) => {
      const mode = edgeModeRef.current;
      if (!mode || edgeBaseValueRef.current == null || edgeHeightRef.current <= 0) {
        return; // base not loaded yet — this drag stays visual-only
      }
      // Full-height drag = full 0..1 range; dragging UP increases.
      const delta = -event.translationY / edgeHeightRef.current;
      const min = mode === 'brightness' ? BRIGHTNESS_MIN : 0;
      const value = Math.min(1, Math.max(min, edgeBaseValueRef.current + delta));
      edgeLastValueRef.current = value;
      edgeFill.setValue(value);
      const atExtreme = value <= min + 0.001 || value >= 0.999;
      if (atExtreme && !edgeBuzzedRef.current) {
        edgeBuzzedRef.current = true;
        hapticSelect();
      }
      const now = nowMs();
      if (now - edgeLastApplyWallMsRef.current >= EDGE_APPLY_INTERVAL_MS) {
        edgeLastApplyWallMsRef.current = now;
        applyEdgeValue(mode, value);
      }
    })
    .onFinalize(() => {
      if (edgeBegunRef.current) {
        const mode = edgeModeRef.current;
        if (mode) {
          // Always commit the final value (the throttle may have skipped it).
          applyEdgeValue(mode, edgeLastValueRef.current);
        }
        setScrollEnabled(true);
        edgeBegunRef.current = false;
      }
      edgeModeRef.current = null;
      edgeBaseValueRef.current = null;
      edgeFill.setValue(0);
      setEdgeMode(null);
    });

  const taps = Gesture.Exclusive(doubleTap, singleTap);
  // Seek, edge drag and hold are mutually exclusive: a horizontal drag seeks,
  // an edge-zone vertical drag controls brightness/volume, a still press
  // boosts — whichever activates first owns the touch.
  const powerGestures = Gesture.Exclusive(seek, edgeDrag, longPress);
  const gesture = Gesture.Simultaneous(taps, pinch, pan, powerGestures);

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        style={[styles.fill, style]}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setContainerSize((prev) =>
            prev.width === width && prev.height === height ? prev : { width, height },
          );
        }}
      >
        <Animated.View
          style={[styles.fill, { transform: [{ translateX }, { translateY }, { scale }] }]}
        >
          <VideoView
            ref={viewRef}
            player={player}
            style={styles.fill}
            contentFit={contentFit}
            nativeControls={false}
            allowsPictureInPicture={false}
          />
        </Animated.View>
        {edgeMode ? (
          <EdgeControlOverlay mode={edgeMode} fill={edgeFill} accent={accentColor} />
        ) : null}
      </Animated.View>
    </GestureDetector>
  );
}

/** v3.2 — the vertical fill bar + icon shown while an edge drag is live.
 *  The fill height is an Animated interpolation, so per-frame gesture
 *  updates never re-render React. */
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
        styles.edgeWrap,
        mode === 'volume' ? styles.edgeRight : styles.edgeLeft,
      ]}
      pointerEvents="none"
    >
      <View style={styles.edgeTrack}>
        <Animated.View
          style={[styles.edgeFillTrack, { height, backgroundColor: accent }]}
        />
      </View>
      <View style={styles.edgeIcon}>
        <Icon name={mode === 'brightness' ? 'sunny' : 'volume-high'} size={18} color={colors.text} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: '#000000',
  },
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
