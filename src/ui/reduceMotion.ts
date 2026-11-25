import { AccessibilityInfo, Animated } from 'react-native';

/**
 * System "reduce motion" / "remove animations" setting, mirrored into a
 * synchronous flag so animation call sites can read it without a hook.
 * Decorative animations use `motionMs()` (0 when reduced); functional
 * timers (e.g. the touch-lock hold ring) are left alone.
 */
let reduced = false;
let started = false;

export function isReduceMotion(): boolean {
  return reduced;
}

/** Duration helper: collapses decorative animations to an instant jump. */
export function motionMs(ms: number): number {
  return reduced ? 0 : ms;
}

/** Spring that becomes an instant jump when motion is reduced. */
export function motionSpring(
  value: Animated.Value,
  toValue: number,
  friction: number,
): Animated.CompositeAnimation {
  return reduced
    ? Animated.timing(value, { toValue, duration: 0, useNativeDriver: true })
    : Animated.spring(value, { toValue, friction, useNativeDriver: true });
}

/** Test hook. */
export function setReduceMotionForTests(value: boolean): void {
  reduced = value;
}

/** Call once at app start. Safe to call repeatedly or without the native module. */
export function startReduceMotionWatcher(): void {
  if (started) {
    return;
  }
  started = true;
  try {
    void AccessibilityInfo?.isReduceMotionEnabled?.()
      .then((v) => {
        reduced = v === true;
      })
      .catch(() => undefined);
    AccessibilityInfo?.addEventListener?.('reduceMotionChanged', (v: boolean) => {
      reduced = v === true;
    });
  } catch {
    // Accessibility module unavailable: keep animations on.
  }
}
