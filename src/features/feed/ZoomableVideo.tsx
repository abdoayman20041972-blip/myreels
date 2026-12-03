import { memo, useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { Animated, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { VideoView, type VideoPlayer } from 'expo-video';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { clampTranslation, clampZoom } from '@/domain/aspectFit';
import { useFeedStore } from '@/state/feedStore';
import { useGestureOverlayStore } from '@/state/gestureOverlayStore';
import { feedLayout } from '@/ui/theme';
import { motionMs } from '@/ui/reduceMotion';

/**
 * Zoomable video surface (plan 5.11 / 6.2):
 * - single tap = play/pause (parent),
 * - double tap = LIKE at the tap point (Phase 5, parent) — when zoomed,
 *   double tap instead resets the zoom to 1x,
 * - pinch 1x-4x, pan only when zoom > 1 with edge clamping (both axes),
 * - while zoom > 1, vertical feed paging is disabled,
 * - zoom resets on video change.
 *
 * v3.6 — the POWER gestures (hold-to-boost 2x, horizontal seek, edge
 * brightness/volume) moved UP to the feed-level PowerGestureLayer:
 * they operate on the ACTIVE player through the screen's registry, so
 * inactive neighbors no longer build dead gesture trees, and the pager can
 * natively wait for the edge drag (see PowerGestureLayer for the whole
 * story). This layer keeps only the surface-local interactions: taps and
 * the zoom pair.
 *
 * Tap timing (v3.6): the single tap gives up after TAP_MAX_DURATION_MS,
 * which must be SHORTER than the hold's activation (270 ms in the power
 * layer) — otherwise a ~250 ms press could both fire the tap (play/pause)
 * and flash the 2x boost. 220 ms also matches the double-tap window.
 */
const ANIM_SPEED = 180;
const PAN_ACTIVATE_OFFSET = 8;
export const TAP_MAX_DURATION_MS = 220;

type ZoomableVideoProps = {
  player: VideoPlayer | null;
  contentFit: 'cover' | 'contain';
  onSingleTap: () => void;
  /** Phase 5: like at the tap point (view coordinates). Called only when
   *  NOT zoomed; while zoomed the double tap resets the zoom instead. */
  onDoubleTap?: ((x: number, y: number) => void) | null;
  videoKey: string;
  /** 8.0.1 — the touch lock: every gesture on the surface is off. */
  locked?: boolean;
  viewRef?: Ref<VideoView>;
  style?: StyleProp<ViewStyle>;
  /** v6.1 — picture-in-picture: allowed + auto-enter on backgrounding. */
  allowsPiP?: boolean;
  /** v6.10 — forwarded to VideoView: the PiP window went up / came down.
   *  The caller (VideoItem) mirrors them into the ui store (pipActive) so
   *  FeedScreen can apply its stop/resume policy without prop-drilling
   *  through FeedList. Note expo-video broadcasts both events to EVERY
   *  mounted VideoView, not just the one floating in the window. */
  onPictureInPictureStart?: () => void;
  /** v6.10 — see onPictureInPictureStart. */
  onPictureInPictureStop?: () => void;
};

/**
 * v4.0 — memo: the video surface (VideoView + gesture tree) is the most
 * expensive thing in the feed to reconcile; neighbors whose props did not
 * change now skip it entirely when the active index flips.
 */
export const ZoomableVideo = memo(function ZoomableVideo({
  player,
  contentFit,
  onSingleTap,
  onDoubleTap,
  videoKey,
  locked = false,
  viewRef,
  style,
  allowsPiP = false,
  onPictureInPictureStart,
  onPictureInPictureStop,
}: ZoomableVideoProps): React.JSX.Element {
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [isZoomed, setIsZoomed] = useState(false);
  const scale = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const baseRef = useRef({ zoom: 1, x: 0, y: 0 });
  const animRef = useRef({ zoom: 1, x: 0, y: 0 });

  const setScrollEnabled = useFeedStore((s) => s.setScrollEnabled);

  // v6.10.x (V-05) — only the surface that PUBLISHED zoom=true may clear it:
  // a neighbor mounting at zoom 1 (FlatList window shift, queue rebuild)
  // must never clobber the active surface's zoomed bit.
  const publishedZoomRef = useRef(false);
  const publishZoom = (zoomed: boolean): void => {
    if (zoomed) {
      publishedZoomRef.current = true;
      useGestureOverlayStore.getState().setZoomed(true);
    } else if (publishedZoomRef.current) {
      publishedZoomRef.current = false;
      useGestureOverlayStore.getState().setZoomed(false);
    }
  };

  const applyValues = (zoom: number, x: number, y: number) => {
    animRef.current = { zoom, x, y };
    const zoomed = zoom > 1.01;
    setIsZoomed(zoomed);
    // v6.10.x (V-05) — mirror the zoom bit for the feed-level power
    // gestures: while zoomed, seek/hold refuse to start (see gestureGates).
    publishZoom(zoomed);
    scale.setValue(zoom);
    translateX.setValue(x);
    translateY.setValue(y);
  };

  const resetZoom = (disableScrollAgain = true) => {
    baseRef.current = { zoom: 1, x: 0, y: 0 };
    Animated.parallel([
      Animated.timing(scale, { toValue: 1, duration: motionMs(ANIM_SPEED), useNativeDriver: true }),
      Animated.timing(translateX, { toValue: 0, duration: motionMs(ANIM_SPEED), useNativeDriver: true }),
      Animated.timing(translateY, { toValue: 0, duration: motionMs(ANIM_SPEED), useNativeDriver: true }),
    ]).start(({ finished }) => {
      // A new pinch/double-tap inside the 180ms reset stops this animation
      // (setValue / a new timing on the same values kills it): finished is
      // then false, and applying (1,0,0) here would clobber that gesture's
      // first frames + flip the zoom bit mid-pinch. Only settle on a REAL
      // completion.
      if (finished) {
        applyValues(1, 0, 0);
      }
    });
    if (disableScrollAgain) {
      setScrollEnabled(true);
    }
  };

  // 8.1.2 — L9: the zoom bit must not outlive this surface. If the video is
  // deleted, hidden or swapped for the error card while zoomed, this component
  // unmounts with the shared bit still true and PowerGestureLayer refuses seek
  // and hold-2x on EVERY video until the app restarts. Retract on unmount.
  useEffect(
    () => () => {
      if (publishedZoomRef.current) {
        publishedZoomRef.current = false;
        useGestureOverlayStore.getState().setZoomed(false);
      }
    },
    [],
  );

  // Zoom resets on video change (plan 5.11). v6.10.x (V-05) — the reset
  // also retracts this surface's zoomed bit in the overlay store (when it
  // had published one), so the next video's seek/hold work immediately.
  useEffect(() => {
    applyValues(1, 0, 0);
    baseRef.current = { zoom: 1, x: 0, y: 0 };
    setScrollEnabled(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoKey]);

  // The gesture tree must not be rebuilt on every parent render (each
  // rebuild re-attaches the native handlers): the callbacks ride refs, so
  // the tree only changes when its real inputs (size, zoom-enabled) do.
  const applyValuesRef = useRef(applyValues);
  const resetZoomRef = useRef(resetZoom);
  const onSingleTapRef = useRef(onSingleTap);
  const onDoubleTapRef = useRef(onDoubleTap);
  useEffect(() => {
    applyValuesRef.current = applyValues;
    resetZoomRef.current = resetZoom;
    onSingleTapRef.current = onSingleTap;
    onDoubleTapRef.current = onDoubleTap;
  });

  const gesture = useMemo(() => {
    const pinch = Gesture.Pinch()
      .enabled(!locked)
      .runOnJS(true)
      .onUpdate((event) => {
        const next = clampZoom(baseRef.current.zoom * event.scale);
        const limitX = ((next - 1) * containerSize.width) / 2;
        const limitY = ((next - 1) * containerSize.height) / 2;
        const x = clampTranslation((baseRef.current.x / Math.max(baseRef.current.zoom, 1)) * next, limitX);
        const y = clampTranslation((baseRef.current.y / Math.max(baseRef.current.zoom, 1)) * next, limitY);
        applyValuesRef.current(next, x, y);
      })
      .onEnd(() => {
        const zoom = animRef.current.zoom;
        baseRef.current = { zoom, x: animRef.current.x, y: animRef.current.y };
        if (zoom <= 1.01) {
          resetZoomRef.current();
        } else {
          setScrollEnabled(false);
        }
      });

    const pan = Gesture.Pan()
      .runOnJS(true)
      .enabled(isZoomed && !locked)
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
        applyValuesRef.current(animRef.current.zoom, x, y);
      })
      .onEnd(() => {
        if (animRef.current.zoom > 1.01) {
          baseRef.current = { zoom: animRef.current.zoom, x: animRef.current.x, y: animRef.current.y };
        }
      });

    const singleTap = Gesture.Tap()
      .enabled(!locked)
      .runOnJS(true)
      .maxDuration(TAP_MAX_DURATION_MS)
      .onEnd(() => {
        onSingleTapRef.current();
      });

    const doubleTap = Gesture.Tap()
      .enabled(!locked)
      .runOnJS(true)
      .numberOfTaps(2)
      // Single tap waits only this long for the second tap (plan 6.2: ~220 ms).
      .maxDelay(feedLayout.tapDoubleWindowMs)
      .onEnd((event) => {
        if (animRef.current.zoom > 1.01) {
          resetZoomRef.current();
          return;
        }
        // Phase 5: like at the tap point instead of toggling zoom.
        onDoubleTapRef.current?.(event.x, event.y);
      });

    const taps = Gesture.Exclusive(doubleTap, singleTap);
    return Gesture.Simultaneous(taps, pinch, pan);
  }, [containerSize.width, containerSize.height, isZoomed, setScrollEnabled, locked]);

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
            allowsPictureInPicture={allowsPiP}
            startsPictureInPictureAutomatically={allowsPiP}
            onPictureInPictureStart={onPictureInPictureStart}
            onPictureInPictureStop={onPictureInPictureStop}
          />
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: '#000000',
  },
});
