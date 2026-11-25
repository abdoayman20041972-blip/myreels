import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import type { VideoPlayer } from 'expo-video';
import { PROGRESS_RTL, fractionFromX, formatClock } from '@/domain/seekGestures';
import { useSettingsStore } from '@/state/settingsStore';
import { useAccent } from '@/ui/useAccent';
import {
  colors as lightColors,
  playerColors as colors,
  feedLayout,
  fonts,
  fontSizes,
  overlay,
  radius,
  softShadow,
} from '@/ui/theme';
import { motionMs } from '@/ui/reduceMotion';

const SCRUB_CARD_W = 64;

/**
 * Thin draggable progress bar (v2.1 redesign):
 * - ALWAYS right-to-left (Arabic UI) — the track pins direction: 'rtl' so it
 *   no longer depends on the device locale, and the physical gesture x is
 *   mapped through fractionFromX(x, width, PROGRESS_RTL): the RIGHT edge is
 *   0% (start), the LEFT edge is 100% (end).
 * - thickness comes from the progressThickness setting (2/3/4dp); touching
 *   grows it to 12dp for aiming.
 * - time label while dragging keeps LTR digit order.
 * - fill color follows the user's accent color.
 * - v4.1: the time label uses formatClock (h:mm:ss above an hour) — a 2h
 *   movie must not read "120:00" while dragging.
 */

type ProgressBarProps = {
  player: VideoPlayer | null;
  fallbackDurationMs: number;
};

export function ProgressBar({ player, fallbackDurationMs }: ProgressBarProps): React.JSX.Element {
  const [progress, setProgress] = useState(0);
  const [touching, setTouching] = useState(false);
  const [dragFraction, setDragFraction] = useState(0);
  const widthRef = useRef(0);
  const [barWidth, setBarWidth] = useState(0);
  const thickness = useSettingsStore((s) => s.progressThickness);
  const accent = useAccent();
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
      toValue: touching ? feedLayout.progressBarHeightActive : thickness,
      duration: motionMs(120),
      useNativeDriver: false,
    }).start();
  }, [touching, thickness, height]);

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
      setDragFraction(fractionFromX(event.x, widthRef.current, PROGRESS_RTL));
    })
    .onEnd((event) => {
      if (widthRef.current > 0 && player) {
        const fraction = fractionFromX(event.x, widthRef.current, PROGRESS_RTL);
        const duration = player.duration;
        if (duration > 0) {
          player.currentTime = fraction * duration;
          // Deep-audit P1-4 — commit the fraction locally in the SAME frame:
          // the bar used to bounce back to the stale position until the next
          // timeUpdate event arrived from the player.
          setProgress(fraction);
        }
      }
      setTouching(false);
    })
    .onFinalize(() => setTouching(false));

  return (
    <View style={styles.wrapper}>
      {/* Phase 2 — the time line is always on (equal-width digits, LTR). */}
      <View style={styles.timeRow} pointerEvents="none">
        <Text style={styles.timeText}>{formatClock(shownFraction * durationMs)}</Text>
        <Text style={styles.timeText}>{formatClock(durationMs)}</Text>
      </View>
      {/* While dragging, a white card floats above the finger with the time. */}
      {touching && barWidth > 0 ? (
        <View
          style={[
            styles.scrubCard,
            {
              left: Math.min(
                Math.max((PROGRESS_RTL ? 1 - shownFraction : shownFraction) * barWidth - SCRUB_CARD_W / 2, 0),
                barWidth - SCRUB_CARD_W,
              ),
            },
          ]}
          pointerEvents="none"
        >
          <Text style={styles.scrubText}>{formatClock(shownFraction * durationMs)}</Text>
        </View>
      ) : null}
      <GestureDetector gesture={pan}>
        <Animated.View
          style={styles.hitArea}
          onLayout={(e) => {
            widthRef.current = e.nativeEvent.layout.width;
            setBarWidth(e.nativeEvent.layout.width);
          }}
        >
          <Animated.View style={[styles.track, { height }]}>
            <View
              style={[
                styles.fill,
                { width: `${Math.round(shownFraction * 1000) / 10}%`, backgroundColor: accent },
              ]}
            />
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
  timeRow: {
    direction: 'ltr', // clock digits must not reflow under the RTL locale
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  timeText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
    textShadowColor: overlay.shadowText,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  scrubCard: {
    position: 'absolute',
    bottom: 40,
    width: SCRUB_CARD_W,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: lightColors.surface,
    alignItems: 'center',
    ...softShadow,
  },
  scrubText: {
    direction: 'ltr',
    color: lightColors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.sm,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  hitArea: {
    minHeight: 28, // v2.1: generous touch area above the thin bar
    justifyContent: 'flex-end',
  },
  track: {
    // Pin the bar right-to-left regardless of the device locale (Arabic UI):
    // the fill (first child) starts at the RIGHT edge and grows leftward.
    direction: 'rtl',
    flexDirection: 'row',
    backgroundColor: overlay.ringSoft,
    borderRadius: 999,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
  },
});
