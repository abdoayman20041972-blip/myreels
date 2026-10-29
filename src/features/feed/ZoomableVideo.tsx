import { useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { Animated, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { VideoView, type VideoPlayer } from 'expo-video';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  clampTranslation,
  clampZoom,
  focusTranslation,
} from '@/domain/aspectFit';
import { useFeedStore } from '@/state/feedStore';
import { feedLayout } from '@/ui/theme';

/**
 * Zoomable video surface (plan 5.11 / 6.2):
 * - single tap = play/pause (parent), double tap = zoom toggle 1x <-> 2.5x at tap point,
 * - pinch 1x-4x, pan only when zoom > 1 with edge clamping (both axes),
 * - while zoom > 1, vertical feed paging is disabled,
 * - zoom resets on video change.
 *
 * The pan handler is ENABLED only while zoomed and activates on a small offset in
 * EITHER axis. A horizontal-only activation offset (the previous behavior) made
 * vertical panning of a zoomed video impossible, because a pure vertical drag
 * never crossed the horizontal threshold while paging was already disabled.
 */
const ANIM_SPEED = 180;
const PAN_ACTIVATE_OFFSET = 8;

type ZoomableVideoProps = {
  player: VideoPlayer | null;
  contentFit: 'cover' | 'contain';
  onSingleTap: () => void;
  videoKey: string;
  viewRef?: Ref<VideoView>;
  style?: StyleProp<ViewStyle>;
};

export function ZoomableVideo({
  player,
  contentFit,
  onSingleTap,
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
      const zoom = clampZoom(2.5);
      const focus = focusTranslation(
        event.x,
        event.y,
        containerSize.width,
        containerSize.height,
        zoom,
      );
      Animated.parallel([
        Animated.timing(scale, { toValue: zoom, duration: ANIM_SPEED, useNativeDriver: true }),
        Animated.timing(translateX, { toValue: focus.x, duration: ANIM_SPEED, useNativeDriver: true }),
        Animated.timing(translateY, { toValue: focus.y, duration: ANIM_SPEED, useNativeDriver: true }),
      ]).start(() => {
        applyValues(zoom, focus.x, focus.y);
        baseRef.current = { zoom, x: focus.x, y: focus.y };
      });
      setScrollEnabled(false);
    });

  const taps = Gesture.Exclusive(doubleTap, singleTap);
  const gesture = Gesture.Simultaneous(taps, pinch, pan);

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
