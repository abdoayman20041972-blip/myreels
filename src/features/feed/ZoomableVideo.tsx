import { useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { Animated, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { VideoView, type VideoPlayer } from 'expo-video';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  clampTranslation,
  clampZoom,
} from '@/domain/aspectFit';
import { SEEK_RTL, seekSpanMs, seekTargetMs } from '@/domain/seekGestures';
import { useFeedStore } from '@/state/feedStore';
import { feedLayout } from '@/ui/theme';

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
 * The pan handler is ENABLED only while zoomed and activates on a small offset in
 * EITHER axis. A horizontal-only activation offset (the previous behavior) made
 * vertical panning of a zoomed video impossible, because a pure vertical drag
 * never crossed the horizontal threshold while paging was already disabled.
 */
const ANIM_SPEED = 180;
const PAN_ACTIVATE_OFFSET = 8;
const HOLD_MIN_DURATION_MS = 300;
/** Dragging farther than this fails the hold, letting the seek take over. */
const HOLD_MAX_DISTANCE = 15;
const SEEK_ACTIVATE_OFFSET_X = 15;
const SEEK_FAIL_OFFSET_Y = 20;
/** Live-scrub commit gate: the player seeks only after the target moved
 * this much MEDIA time since the last commit. Frame-rate independent and
 * purely derived from the drag — slow drags seek rarely, fast drags keep
 * the preview flowing. The final target is always committed on release. */
const SEEK_COMMIT_DELTA_MS = 250;

type ZoomableVideoProps = {
  player: VideoPlayer | null;
  contentFit: 'cover' | 'contain';
  onSingleTap: () => void;
  /** Phase 5: like at the tap point (view coordinates). Called only when
   * NOT zoomed; while zoomed the double tap resets the zoom instead. */
  onDoubleTap?: ((x: number, y: number) => void) | null;
  /** Phase 6: hold started (finger down past HOLD_MIN_DURATION_MS). */
  onHoldStart?: (() => void) | null;
  /** Phase 6: hold ended or was cancelled (finger lifted / dragged away /
   * gesture destroyed). Always eventually follows a started hold. */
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
}: ZoomableVideoProps): React.JSX.Element {
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [isZoomed, setIsZoomed] = useState(false);
  const scale = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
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
  const seekLastTargetRef = useRef(0);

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

  // Phase 6 — press-and-hold speed boost. maxDistance lets a drag fail the
  // hold so the seek gesture can take over.
  const longPress = Gesture.LongPress()
    .runOnJS(true)
    .minDuration(HOLD_MIN_DURATION_MS)
    .maxDistance(HOLD_MAX_DISTANCE)
    .onStart(() => {
      holdBegunRef.current = true;
      onHoldStart?.();
    })
    .onFinalize(() => {
      // Fires on release AND on cancellation — exactly-once cleanup.
      if (holdBegunRef.current) {
        holdBegunRef.current = false;
        onHoldEnd?.();
      }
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
      seekLastTargetRef.current = target;
      onSeekUpdate?.(target);
      if (Math.abs(target - seekLastCommitMsRef.current) >= SEEK_COMMIT_DELTA_MS) {
        seekLastCommitMsRef.current = target;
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

  const taps = Gesture.Exclusive(doubleTap, singleTap);
  // Seek and hold are mutually exclusive: dragging fails the hold and seeks;
  // an active hold keeps its finger's drag rights (maxDistance fails it
  // first, so in practice the seek always wins a real drag).
  const powerGestures = Gesture.Exclusive(seek, longPress);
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
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: '#000000',
  },
});
