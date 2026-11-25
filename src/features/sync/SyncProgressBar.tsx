import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useLibraryStore } from '@/state/libraryStore';
import { useAccent } from '@/ui/useAccent';
import { colors } from '@/ui/theme';
import { isReduceMotion } from '@/ui/reduceMotion';

/**
 * Slim indeterminate sync bar (Phase 3), shown wherever a scan runs.
 *
 * Why indeterminate: the asset total is unknown until the scan finishes, so
 * any percentage would be fabricated. The accent segment slides across the
 * track while the companion text near it (folders header) carries the real
 * found-count. Native driver keeps it smooth even while the JS thread is
 * busy with MediaLibrary paging and SQLite writes.
 */

const SEGMENT_FRACTION = 0.35;
const CYCLE_MS = 1100;

type SyncProgressBarProps = {
  /** Outer margins are the caller's business (folders header vs settings card). */
  style?: StyleProp<ViewStyle>;
};

export function SyncProgressBar({ style }: SyncProgressBarProps): React.JSX.Element | null {
  const accent = useAccent();
  const syncing = useLibraryStore((s) => s.syncing);
  const [trackWidth, setTrackWidth] = useState(0);
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!syncing) {
      return undefined;
    }
    progress.setValue(0);
    if (isReduceMotion()) {
      // Reduced motion: a static segment instead of a sweeping loop.
      progress.setValue(0.5);
      return undefined;
    }
    const loop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: CYCLE_MS,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [syncing, progress]);

  if (!syncing) {
    return null;
  }

  const segmentWidth = trackWidth * SEGMENT_FRACTION;
  const travel = Math.max(0, trackWidth - segmentWidth);

  return (
    <View
      style={[styles.track, style]}
      pointerEvents="none"
      testID="sync-progress-track"
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
    >
      <Animated.View
        style={[
          styles.segment,
          { width: segmentWidth, backgroundColor: accent },
          {
            transform: [
              {
                translateX: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, travel],
                }),
              },
            ],
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.elevated,
    overflow: 'hidden',
    marginTop: 4,
  },
  segment: {
    height: '100%',
    borderRadius: 2,
  },
});
