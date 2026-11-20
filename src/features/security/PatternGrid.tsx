import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  PATTERN_DOTS,
  PATTERN_MIN_DOTS,
  patternDotCenter,
  patternHitRadius,
  patternSegment,
} from '@/domain/lockMethods';
import { useAccent } from '@/ui/useAccent';
import { colors } from '@/ui/theme';

/**
 * v6.9 — the 3×3 PATTERN grid (the shared drawing surface for the lock
 * screen and the setup sheet).
 *
 * - react-native-gesture-handler Pan (runOnJS, the codebase's established
 *   gesture pattern — see PowerGestureLayer): a finger down selects the dot
 *   it lands on, dragging over more dots extends the pattern; lifting the
 *   finger finishes it.
 * - minimum 4 linked dots (PATTERN_MIN_DOTS): a shorter drag is simply not
 *   reported (the parent's hint says «اربط 4 نقاط على الأقل»).
 * - connectors are thin rotated Views (length + angle from the PURE
 *   patternSegment helper) — no SVG dependency.
 * - to clear the drawing between attempts the PARENT remounts the grid
 *   (`key={attempt}`) — cheaper and rule-cleaner than a reset prop.
 */
export function PatternGrid({
  onPatternComplete,
  error = false,
  disabled = false,
  side = 264,
}: {
  /** Fired when the finger lifts with >= 4 dots selected. */
  onPatternComplete: (dots: number[]) => void;
  /** Red state for wrong patterns (managed by the parent). */
  error?: boolean;
  /** Dim the grid while a verify grinds. */
  disabled?: boolean;
  /** Grid side length in dp. */
  side?: number;
}): React.JSX.Element {
  const accent = useAccent();
  // The gesture is memoized (the codebase's PowerGestureLayer pattern) and
  // reads/mutates the selection through a REF — RNGH callbacks fire on the
  // JS thread between renders, so a ref is the only source that is never
  // stale mid-drag; state mirrors it for painting.
  const selectedRef = useRef<number[]>([]);
  const [selected, setSelected] = useState<number[]>([]);

  const hitTest = useCallback(
    (x: number, y: number, current: number[]): number[] => {
      const radius = patternHitRadius(side);
      for (let i = 0; i < PATTERN_DOTS; i += 1) {
        if (current.includes(i)) {
          continue;
        }
        const c = patternDotCenter(i, side);
        if (Math.hypot(x - c.x, y - c.y) <= radius) {
          return [...current, i];
        }
      }
      return current;
    },
    [side],
  );

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .minDistance(0)
        .onBegin((e) => {
          if (disabled) {
            return;
          }
          const next = hitTest(e.x, e.y, selectedRef.current);
          selectedRef.current = next;
          setSelected(next);
        })
        .onUpdate((e) => {
          if (disabled) {
            return;
          }
          const next = hitTest(e.x, e.y, selectedRef.current);
          if (next.length !== selectedRef.current.length) {
            selectedRef.current = next;
            setSelected(next);
          }
        })
        .onEnd((e) => {
          if (disabled) {
            return;
          }
          const next = hitTest(e.x, e.y, selectedRef.current);
          selectedRef.current = next;
          setSelected(next);
          if (next.length >= PATTERN_MIN_DOTS) {
            onPatternComplete(next);
          }
        }),
    [disabled, hitTest, onPatternComplete],
  );

  const lineColor = error ? colors.danger : accent;

  return (
    <View style={styles.wrap}>
      <GestureDetector gesture={pan}>
        <View
          style={[styles.grid, { width: side, height: side }, disabled && styles.gridDisabled]}
        >
          {selected.slice(0, -1).map((dot, i) => {
            const from = patternDotCenter(dot, side);
            const to = patternDotCenter(selected[i + 1], side);
            const seg = patternSegment(from.x, from.y, to.x, to.y);
            return (
              <View
                key={`seg-${i}`}
                style={{
                  position: 'absolute',
                  left: seg.midX - seg.length / 2,
                  top: seg.midY - 1.5,
                  width: seg.length,
                  height: 3,
                  borderRadius: 1.5,
                  backgroundColor: lineColor,
                  transform: [{ rotate: `${seg.angleRad}rad` }],
                }}
              />
            );
          })}
          {Array.from({ length: PATTERN_DOTS }, (_, i) => {
            const center = patternDotCenter(i, side);
            const fill = selected.includes(i) ? (error ? colors.danger : accent) : undefined;
            return (
              <View
                key={`dot-${i}`}
                style={[
                  styles.dot,
                  {
                    left: center.x - 14,
                    top: center.y - 14,
                    backgroundColor: fill ?? colors.raised,
                    borderColor: fill ?? colors.borderStrong,
                  },
                ]}
              />
            );
          })}
        </View>
      </GestureDetector>
      {/* The reset affordance sits OUTSIDE the gesture area (a touch inside
          the grid draws; it must not double as a button). */}
      <Pressable
        onPress={() => {
          selectedRef.current = [];
          setSelected([]);
        }}
        disabled={disabled || selected.length === 0}
        accessibilityRole="button"
        accessibilityLabel="reset-pattern"
        hitSlop={6}
      >
        <Text style={[styles.reset, (disabled || selected.length === 0) && styles.resetDim]}>
          {'↺'}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    gap: 6,
  },
  grid: {
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
    overflow: 'hidden',
  },
  gridDisabled: {
    opacity: 0.45,
  },
  dot: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
  },
  reset: {
    color: colors.textSecondary,
    fontSize: 20,
    textAlign: 'center',
    includeFontPadding: false,
    minWidth: 44,
  },
  resetDim: {
    opacity: 0.35,
  },
});
