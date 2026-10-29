import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import type { VideoPlayer } from 'expo-video';
import { colors, feedLayout, fonts, fontSizes } from '@/ui/theme';

/**
 * Thin progress bar (3dp, 12dp when touched), draggable to seek with a time
 * label (mm:ss / mm:ss) while dragging (plan 6.2).
 */
function formatTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

type ProgressBarProps = {
  player: VideoPlayer | null;
  fallbackDurationMs: number;
};

export function ProgressBar({ player, fallbackDurationMs }: ProgressBarProps): React.JSX.Element {
  const [progress, setProgress] = useState(0);
  const [touching, setTouching] = useState(false);
  const [dragFraction, setDragFraction] = useState(0);
  const widthRef = useRef(0);
  const height = useRef(new Animated.Value(feedLayout.progressBarHeight)).current;

  useEffect(() => {
    if (!player) {
      return;
    }
    const sub = player.addListener('timeUpdate', ({ currentTime }) => {
      const duration = player.duration;
      if (duration > 0) {
        setProgress(Math.min(1, Math.max(0, currentTime / duration)));
      }
    });
    return () => sub.remove();
  }, [player]);

  useEffect(() => {
    Animated.timing(height, {
      toValue: touching ? feedLayout.progressBarHeightActive : feedLayout.progressBarHeight,
      duration: 120,
      useNativeDriver: false,
    }).start();
  }, [touching, height]);

  const durationMs = (player?.duration ?? 0) * 1000 || fallbackDurationMs;
  const shownFraction = touching ? dragFraction : progress;

  const pan = Gesture.Pan()
    .runOnJS(true)
    .minDistance(0)
    .activeOffsetX([-10, 10])
    .failOffsetY([-12, 12])
    .onBegin(() => setTouching(true))
    .onUpdate((event) => {
      if (widthRef.current <= 0) {
        return;
      }
      const fraction = Math.min(1, Math.max(0, event.x / widthRef.current));
      setDragFraction(fraction);
    })
    .onEnd((event) => {
      if (widthRef.current > 0 && player) {
        const fraction = Math.min(1, Math.max(0, event.x / widthRef.current));
        const duration = player.duration;
        if (duration > 0) {
          player.currentTime = fraction * duration;
        }
      }
      setTouching(false);
    })
    .onFinalize(() => setTouching(false));

  return (
    <View style={styles.wrapper}>
      {touching ? (
        <Text style={styles.timeLabel}>
          {formatTime(shownFraction * durationMs)} / {formatTime(durationMs)}
        </Text>
      ) : null}
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[styles.hitArea]}
          onLayout={(e) => {
            widthRef.current = e.nativeEvent.layout.width;
          }}
        >
          <Animated.View style={[styles.track, { height }]}>
            <View style={[styles.fill, { width: `${Math.round(shownFraction * 100)}%` }]} />
          </Animated.View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'stretch',
  },
  timeLabel: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    textAlign: 'center',
    marginBottom: 6,
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  hitArea: {
    minHeight: 24,
    justifyContent: 'flex-end',
  },
  track: {
    backgroundColor: 'rgba(255,255,255,0.25)',
    borderRadius: 2,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    backgroundColor: colors.accent,
  },
});
