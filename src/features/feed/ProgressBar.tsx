import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import type { VideoPlayer } from 'expo-video';
import { PROGRESS_RTL, fractionFromX, formatClock } from '@/domain/seekGestures';
import { useSettingsStore } from '@/state/settingsStore';
import { useGestureOverlayStore } from '@/state/gestureOverlayStore';
import { useAccent } from '@/ui/useAccent';
import {
  colors as lightColors,
  feedLayout,
  fonts,
  fontSizes,
  overlay,
  radius,
  softShadow,
} from '@/ui/theme';
import { motionMs } from '@/ui/reduceMotion';

const SCRUB_CARD_W = 64;
const KNOB = 16;
/** How often the bar samples the clock while playing (the shared
 *  timeUpdate event only fires every 0.5s — too coarse for a bar). */
const PROGRESS_TICK_MS = 100;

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
  // A replaced player (recycled cell, decrypted source arriving) starts at 0:
  // the old fill must not linger until the first timeUpdate. Render-phase
  // reset (the effect form is forbidden by react-hooks/set-state-in-effect).
  const [barPlayer, setBarPlayer] = useState(player);
  if (barPlayer !== player) {
    setBarPlayer(player);
    setProgress(0);
  }
  const [touching, setTouching] = useState(false);
  const [dragFraction, setDragFraction] = useState(0);
  const widthRef = useRef(0);
  const [barWidth, setBarWidth] = useState(0);
  const thickness = useSettingsStore((s) => s.progressThickness);
  const accent = useAccent();
  // ONE 0..1 driver for the whole seek look (thickness, track color, knob,
  // time card): everything eases in and out together instead of popping.
  const mode = useRef(new Animated.Value(0)).current;
  // The fill / knob / card position: an Animated value written straight from
  // the gesture callbacks, so a drag moves the visuals without waiting for a
  // React render (React state only feeds the time label).
  const frac = useRef(new Animated.Value(0)).current;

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

  // The shared timeUpdate interval is 0.5s (VideoItem tunes it for the
  // watch tracker, which likes a calm cadence). A thin bar stepping twice
  // a second reads as broken ("the bar isn't smooth" — v7.3.2 field
  // report), so while the player is PLAYING the bar samples the clock
  // itself at 10 Hz. Paused players (every neighbor cell) cost nothing.
  useEffect(() => {
    if (!player) {
      return;
    }
    const id = setInterval(() => {
      const duration = player.duration;
      if (player.playing && duration > 0) {
        setProgress(Math.min(1, Math.max(0, player.currentTime / duration)));
      }
    }, PROGRESS_TICK_MS);
    return () => clearInterval(id);
  }, [player]);

  // The horizontal swipe-seek (PowerGestureLayer) publishes its target here:
  // the bar follows it exactly like a bar drag (thick, knob, same fill).
  const swipeTargetMs = useGestureOverlayStore((s) => s.seek?.targetMs ?? null);
  const swiping = swipeTargetMs !== null;
  const active = touching || swiping;

  useEffect(() => {
    Animated.timing(mode, {
      toValue: active ? 1 : 0,
      duration: motionMs(active ? 160 : 220),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [active, mode]);
  const height = mode.interpolate({
    inputRange: [0, 1],
    outputRange: [thickness, feedLayout.progressBarHeightActive],
  });
  const knobScale = mode.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] });

  const durationMs = (player?.duration ?? 0) * 1000 || fallbackDurationMs;
  const swipeFraction =
    swipeTargetMs !== null && durationMs > 0 ? Math.min(1, Math.max(0, swipeTargetMs / durationMs)) : 0;
  // Carry the swipe target into `progress` while swiping (render-phase, like
  // the player reset above): when the swipe ends the bar already sits AT the
  // landing point. Without this it snapped back to the pre-swipe position
  // until the next player time event (up to 0.5s, never while paused) and
  // then jumped forward — the bar «cutting out» after a swipe-seek.
  if (swiping && progress !== swipeFraction) {
    setProgress(swipeFraction);
  }
  const shownFraction = touching ? dragFraction : swiping ? swipeFraction : progress;
  // Visuals follow `frac`: the finger exactly for a bar drag; a short linear
  // glide between the ~25 Hz swipe updates; the player clock otherwise.
  useEffect(() => {
    if (touching) {
      return;
    }
    if (swiping) {
      Animated.timing(frac, {
        toValue: swipeFraction,
        duration: 60,
        easing: Easing.linear,
        useNativeDriver: false,
      }).start();
    } else {
      frac.stopAnimation();
      frac.setValue(progress);
    }
  }, [touching, swiping, swipeFraction, progress, frac]);
  const fillWidth = frac.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  const edgeFrom = (v: number): number => Math.min(Math.max(v, 0), Math.max(barWidth, 1));
  // Physical left of a box of width `w` centred on the fill's leading edge
  // (the bar fills from the right: edge at (1 - fraction) of the width).
  const centredLeft = (w: number): Animated.AnimatedInterpolation<number> => {
    const eps = Math.min(0.49, w / 2 / Math.max(barWidth, 1));
    const hi = edgeFrom(barWidth) - w;
    return frac.interpolate({
      inputRange: [0, eps, 1 - eps, 1],
      outputRange: [hi, hi, 0, 0],
      extrapolate: 'clamp',
    });
  };

  const pan = Gesture.Pan()
    .runOnJS(true)
    .minDistance(0)
    .activeOffsetX([-10, 10])
    .failOffsetY([-12, 12])
    .onBegin((event) => {
      // Seed the drag from the touch point. Without this, shownFraction
      // flips to the PREVIOUS drag's fraction (0 before the first drag)
      // the moment the finger lands, and the bar + time card sit at the
      // wrong position until the finger moves 10dp.
      if (widthRef.current > 0) {
        const f = fractionFromX(event.x, widthRef.current, PROGRESS_RTL);
        frac.stopAnimation();
        frac.setValue(f);
        setDragFraction(f);
      }
      setTouching(true);
    })
    .onUpdate((event) => {
      if (widthRef.current <= 0) {
        return;
      }
      const f = fractionFromX(event.x, widthRef.current, PROGRESS_RTL);
      frac.setValue(f);
      setDragFraction(f);
    })
    .onEnd((event, success) => {
      // A FAILED end (vertical slip past failOffsetY, another handler
      // stealing the touch) must NOT commit: the video used to jump to
      // wherever the finger happened to be when the gesture broke.
      if (success && widthRef.current > 0 && player) {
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
      {/* While dragging, a white card floats above the finger with the time. */}
      {barWidth > 0 ? (
        <Animated.View
          style={[
            styles.scrubCard,
            {
              opacity: mode,
              left: centredLeft(SCRUB_CARD_W),
            },
          ]}
          pointerEvents="none"
        >
          <Text style={styles.scrubText}>{formatClock(shownFraction * durationMs)}</Text>
        </Animated.View>
      ) : null}
      <GestureDetector gesture={pan}>
        <Animated.View
          testID="progress-hit-area"
          style={styles.hitArea}
          onLayout={(e) => {
            widthRef.current = e.nativeEvent.layout.width;
            setBarWidth(e.nativeEvent.layout.width);
          }}
        >
          <Animated.View style={[styles.track, { height }]}>
            <Animated.View
              testID="progress-fill"
              style={[
                styles.fill,
                { width: fillWidth, backgroundColor: accent },
              ]}
            />
          </Animated.View>
          {barWidth > 0 ? (
            <Animated.View
              testID="progress-knob"
              pointerEvents="none"
              style={[
                styles.knob,
                {
                  left: centredLeft(KNOB),
                  backgroundColor: accent,
                  opacity: mode,
                  transform: [{ scale: knobScale }],
                },
              ]}
            />
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'stretch',
    // PHYSICAL coordinates: `left` is mirrored under an RTL layout, which
    // made the time card (and now the knob) slide the OPPOSITE way to the
    // fill while scrubbing — the «reversed time» the user saw. The track
    // pins its own direction below.
    direction: 'ltr',
  },
  scrubCard: {
    position: 'absolute',
    bottom: 48,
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
    borderRadius: 999,
  },
  knob: {
    position: 'absolute',
    bottom: -2,
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
});
