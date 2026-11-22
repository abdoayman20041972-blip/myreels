import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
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
      // v7.0.2 — the NEAREST free dot inside the radius (not the first one
      // in index order), so a touch always lands on the dot it is closest to.
      const radius = patternHitRadius(side);
      let best = -1;
      let bestDist = Infinity;
      for (let i = 0; i < PATTERN_DOTS; i += 1) {
        if (current.includes(i)) {
          continue;
        }
        const c = patternDotCenter(i, side);
        const dist = Math.hypot(x - c.x, y - c.y);
        if (dist <= radius && dist < bestDist) {
          best = i;
          bestDist = dist;
        }
      }
      return best >= 0 ? [...current, best] : current;
    },
    [side],
  );

  // v7.0.1 — plain touch events + the grid's REAL on-screen origin.
  // The RNGH Pan reported coordinates that were offset inside the sheet's
  // Dialog window (a finger on one dot drew on another). pageX/pageY are
  // measured against the same window as measureInWindow, so the two always
  // agree, whatever the window insets are.
  const gridRef = useRef<ComponentRef<typeof View>>(null);
  const originRef = useRef({ x: 0, y: 0, w: side });

  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  const feed = useCallback(
    (pageX: number, pageY: number, restart = false) => {
      const o = originRef.current;
      const scale = o.w > 0 ? side / o.w : 1;
      const x = (pageX - o.x) * scale;
      const y = (pageY - o.y) * scale;
      const from = restart ? null : lastPointRef.current;
      lastPointRef.current = { x, y };
      // Walk the straight line from the previous touch sample to this one in
      // small steps: a fast swipe across the grid skips frames, and without
      // this the dot in the middle of the swipe was never touched.
      const dist = from ? Math.hypot(x - from.x, y - from.y) : 0;
      const steps = from ? Math.max(1, Math.ceil(dist / 8)) : 1;
      let next = selectedRef.current;
      for (let k = 1; k <= steps; k += 1) {
        const t = k / steps;
        const px = from ? from.x + (x - from.x) * t : x;
        const py = from ? from.y + (y - from.y) * t : y;
        next = hitTest(px, py, next);
      }
      if (next.length !== selectedRef.current.length) {
        selectedRef.current = next;
        setSelected(next);
      }
    },
    [hitTest, side],
  );

  const onStart = useCallback(
    (e: GestureResponderEvent) => {
      if (disabled) {
        return;
      }
      const { pageX, pageY } = e.nativeEvent;
      gridRef.current?.measureInWindow((x, y, w) => {
        originRef.current = { x, y, w };
        feed(pageX, pageY, true);
      });
    },
    [disabled, feed],
  );

  const onMove = useCallback(
    (e: GestureResponderEvent) => {
      if (!disabled) {
        feed(e.nativeEvent.pageX, e.nativeEvent.pageY);
      }
    },
    [disabled, feed],
  );

  const onEnd = useCallback(
    (e: GestureResponderEvent) => {
      if (disabled) {
        return;
      }
      feed(e.nativeEvent.pageX, e.nativeEvent.pageY);
      if (selectedRef.current.length >= PATTERN_MIN_DOTS) {
        onPatternComplete(selectedRef.current);
      }
    },
    [disabled, feed, onPatternComplete],
  );

  const lineColor = error ? colors.danger : accent;

  return (
    <View style={styles.wrap}>
      <View
        ref={gridRef}
        collapsable={false}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={onStart}
        onResponderMove={onMove}
        onResponderRelease={onEnd}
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
