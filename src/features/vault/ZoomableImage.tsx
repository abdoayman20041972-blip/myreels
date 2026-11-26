import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  doubleTapZoom,
  isZoomed,
  panZoom,
  pinchZoom,
  type ViewSize,
  type ZoomPan,
} from '@/domain/imageZoom';
import { feedLayout } from '@/ui/theme';
import { motionMs } from '@/ui/reduceMotion';

/**
 * Zoomable photo surface for the vault viewer (v5.7 — «تكبير الصور»).
 *
 * - pinch 1x–4x anchored at the fingers' focal point,
 * - pan (clamped to the photo's edges) while zoomed,
 * - double tap: zoom to 2.5x at the tap point / back to 1x,
 * - zoom resets when the photo changes,
 * - `onZoomChange` tells the parent so it can hide the nav chrome (arrows,
 *   counter, actions) that would otherwise sit on top of the dragged photo.
 *
 * The parent's swipe-to-navigate pan keeps working while zoom == 1 — the
 * zoom pan below only activates once zoomed, and RNGH lets the inner
 * detector claim the drag before the outer one.
 */
type ZoomableImageProps = {
  /** Decrypted data uri of the (already loaded) photo. */
  uri: string;
  /** Entry identity — zoom resets when it changes. */
  photoKey: string;
  onZoomChange?: (zoomed: boolean) => void;
};

const PAN_ACTIVATE_OFFSET = 8;
const RESET_SPEED_MS = 180;

export const ZoomableImage = memo(function ZoomableImage({
  uri,
  photoKey,
  onZoomChange,
}: ZoomableImageProps): React.JSX.Element {
  const [view, setView] = useState<ViewSize>({ width: 0, height: 0 });
  const [zoomed, setZoomed] = useState(false);
  const scale = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  /** Transform when the current gesture (re)based. */
  const baseRef = useRef<ZoomPan>({ zoom: 1, x: 0, y: 0 });
  /** Latest applied transform — readable from gesture callbacks. */
  const animRef = useRef<ZoomPan>({ zoom: 1, x: 0, y: 0 });
  /** Focal point when the pinch started. */
  const focalRef = useRef({ x: 0, y: 0 });
  /** Latest view size — readable from gesture callbacks. */
  const viewRef = useRef<ViewSize>({ width: 0, height: 0 });
  const onZoomChangeRef = useRef(onZoomChange);
  useEffect(() => {
    onZoomChangeRef.current = onZoomChange;
  }, [onZoomChange]);

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  const applyValues = (next: ZoomPan): void => {
    animRef.current = next;
    const nowZoomed = isZoomed(next);
    setZoomed((prev) => (prev === nowZoomed ? prev : nowZoomed));
    scale.setValue(next.zoom);
    translateX.setValue(next.x);
    translateY.setValue(next.y);
  };

  const animateTo = (next: ZoomPan): void => {
    baseRef.current = next;
    const nowZoomed = isZoomed(next);
    setZoomed((prev) => (prev === nowZoomed ? prev : nowZoomed));
    Animated.parallel([
      Animated.timing(scale, { toValue: next.zoom, duration: motionMs(RESET_SPEED_MS), useNativeDriver: true }),
      Animated.timing(translateX, { toValue: next.x, duration: motionMs(RESET_SPEED_MS), useNativeDriver: true }),
      Animated.timing(translateY, { toValue: next.y, duration: motionMs(RESET_SPEED_MS), useNativeDriver: true }),
    ]).start(({ finished }) => {
      // A pinch/double-tap that starts inside the reset animation stops it
      // (the gesture's setValue / the new timing kills it): finished is then
      // false, and applying `next` here would clobber the live gesture's
      // first frames. Only settle on a REAL completion.
      if (finished) {
        applyValues(next);
      }
    });
  };

  useEffect(() => {
    onZoomChangeRef.current?.(zoomed);
  }, [zoomed]);

  // Zoom resets on photo change.
  useEffect(() => {
    applyValues({ zoom: 1, x: 0, y: 0 });
    baseRef.current = { zoom: 1, x: 0, y: 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoKey]);

  // H-19 (تقرير المرحلة 6) — the gesture gates are MEMOIZED (the
  // PhotoPager/v6.5 pattern): the old code rebuilt Pinch/Pan/Tap/
  // Simultaneous on EVERY render, re-binding handlers underneath an
  // in-flight gesture whenever onZoomChange re-rendered the parent. The
  // closures are safe to freeze: they only touch refs (baseRef/animRef/
  // viewRef/focalRef), stable Animated values and setters — and `pan` alone
  // rebuilds on `zoomed` (it flips .enabled).
  /* eslint-disable react-hooks/exhaustive-deps -- frozen-ref closures */
  const pinch = useMemo(
    () =>
      Gesture.Pinch()
        .runOnJS(true)
        .onBegin((event) => {
          focalRef.current = { x: event.focalX, y: event.focalY };
        })
        .onUpdate((event) => {
          applyValues(
            pinchZoom(
              baseRef.current,
              event.scale,
              focalRef.current.x,
              focalRef.current.y,
              event.focalX,
              event.focalY,
              viewRef.current,
            ),
          );
        })
        .onEnd(() => {
          // Rebase so the NEXT pinch starts from here; spring back when the
          // fingers collapsed the photo below 1x.
          baseRef.current = animRef.current;
          if (!isZoomed(animRef.current)) {
            animateTo({ zoom: 1, x: 0, y: 0 });
          }
        }),
    [],
  );

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .enabled(zoomed)
        .minPointers(1)
        .maxPointers(1)
        .activeOffsetX([-PAN_ACTIVATE_OFFSET, PAN_ACTIVATE_OFFSET])
        .activeOffsetY([-PAN_ACTIVATE_OFFSET, PAN_ACTIVATE_OFFSET])
        .onUpdate((event) => {
          applyValues(
            panZoom(
              baseRef.current,
              event.translationX,
              event.translationY,
              viewRef.current,
            ),
          );
        })
        .onEnd(() => {
          if (isZoomed(animRef.current)) {
            baseRef.current = animRef.current;
          }
        }),
    [zoomed],
  );

  const doubleTap = useMemo(
    () =>
      Gesture.Tap()
        .runOnJS(true)
        .numberOfTaps(2)
        .maxDelay(feedLayout.tapDoubleWindowMs)
        .onEnd((event) => {
          animateTo(doubleTapZoom(animRef.current, event.x, event.y, viewRef.current));
        }),
    [],
  );

  const gesture = useMemo(
    () => Gesture.Simultaneous(doubleTap, pinch, pan),
    [doubleTap, pinch, pan],
  );
  /* eslint-enable react-hooks/exhaustive-deps */

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        style={styles.fill}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setView((prev) =>
            prev.width === width && prev.height === height ? prev : { width, height },
          );
        }}
      >
        <Animated.View
          style={[styles.fill, { transform: [{ translateX }, { translateY }, { scale }] }]}
        >
          <Image source={{ uri }} style={styles.fill} resizeMode="contain" />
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
  },
});
