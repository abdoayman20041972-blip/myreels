import { StyleSheet, Text, View } from 'react-native';
import { useGestureOverlayStore } from '@/state/gestureOverlayStore';
import { formatClock, formatSeekDeltaLabel } from '@/domain/seekGestures';
import { strings } from '@/ui/strings.ar';
import { playerColors as colors, fonts, fontSizes, radius, spacing, absoluteFill } from '@/ui/theme';

/**
 * v3.3 — the seek bubble as an ISOLATED leaf. It subscribes to the tiny
 * gesture overlay store, so the ~12 Hz preview updates during a drag
 * re-render ONLY this view — no longer the whole VideoItem on top of the
 * (already throttled) gesture layer.
 */
export function SeekBubble(): React.JSX.Element | null {
  const seek = useGestureOverlayStore((s) => s.seek);
  // The parent passes through when idle; the null check keeps the store
  // subscription cheap instead of mounting an empty overlay.
  if (!seek) {
    return null;
  }
  return (
    <View style={styles.wrap} pointerEvents="none">
      <View style={styles.bubble}>
        <Text style={styles.target}>{formatClock(seek.targetMs)}</Text>
        {/* One LRM-pinned string: separate children («+1» then «ث») let
            Android's bidi reorder the line to «ث 1+». */}
        <Text style={styles.delta}>
          {formatSeekDeltaLabel(seek.targetMs - seek.fromMs, strings.secondsShort)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    ...absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubble: {
    backgroundColor: 'rgba(18,18,20,0.75)',
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    alignItems: 'center',
    gap: spacing.xs,
    minWidth: 140,
  },
  target: {
    direction: 'ltr', // clock digits must not reflow under the RTL locale
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.title,
  },
  delta: {
    direction: 'ltr', // hint only — the LRM in the string does the real work
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
});
