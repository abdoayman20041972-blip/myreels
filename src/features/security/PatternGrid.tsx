import { useCallback, useRef, useState } from 'react';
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
 * v7.0.5 — the 3×3 PATTERN grid (the shared drawing surface for the lock
 * screen and the setup sheet).
 *
 * ROOT-CAUSE FIX for «the line draws on another dot / dots in my path are
 * missed». The v7.0.1 grid subtracted TWO DIFFERENT measurement pipelines:
 *
 *   finger  = e.nativeEvent.pageX/pageY      (native MotionEvent, relative
 *                                             to the ROOT VIEW of whatever
 *                                             window hosts the touch — the
 *                                             main window OR the sheet's
 *                                             Modal Dialog window)
 *   origin  = measureInWindow(cb)            (a walk of the FABRIC SHADOW
 *                                             TREE + RootViewUtil's
 *                                             viewport offset, returned
 *                                             ASYNCHRONOUSLY)
 *
 * The two disagree (Dialog window geometry, inset modes, transform
 * handling), and every disagreement becomes a constant offset applied to
 * every touch sample: touches map to shifted positions → wrong dots
 * selected → corridors miss dots near the path's edge. That is why the
 * two earlier fixes (v7.0.1 pageX+measureInWindow, v7.0.3 nearest-dot +
 * interpolation) never fully worked on the device — both kept mixing the
 * pipelines. measureInWindow's async callback ALSO raced the first move
 * events of every gesture (the grid remounts `key={attempt}` per attempt,
 * so originRef restarted at {0,0} and absolute screen coordinates were fed
 * into the 264 dp grid).
 *
 * v7.0.5 calibrates from the EVENT ITSELF — one pipeline, synchronous:
 *
 * - the grid's visual children (dots, connectors) are pointerEvents="none",
 *   so the native touch TARGET of any touch that starts on the grid is the
 *   grid view itself;
 * - onResponderGrant therefore receives locationX/locationY that are
 *   GRID-LOCAL by construction (TouchesHelper derives them from the very
 *   hit-test that found the target), so
 *       origin = { pageX - locationX, pageY - locationY }
 *   is the grid's true position in pageX-space, whatever window/insets/
 *   transforms are in play — measured from ONE event through ONE pipeline;
 * - every later sample maps through that offset with pageX/pageY (which,
 *   unlike locationX, NEVER changes space mid-gesture: JSTouchDispatcher
 *   re-resolves the hit target on every MOVE, but pageX stays root-view
 *   relative). No measureInWindow, no async callback, no race.
 *
 * Everything else is unchanged from v7.0.3: minimum 4 linked dots
 * (PATTERN_MIN_DOTS) — a shorter drag is simply not reported; connectors
 * are thin rotated Views from the PURE patternSegment helper; the PARENT
 * remounts the grid (`key={attempt}`) to clear the drawing between
 * attempts.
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
  // The gesture is memoized and reads/mutates the selection through a REF —
  // responder callbacks fire on the JS thread between renders, so a ref is
  // the only source that is never stale mid-drag; state mirrors it for
  // painting.
  const selectedRef = useRef<number[]>([]);
  const [selected, setSelected] = useState<number[]>([]);

  const hitTest = useCallback(
    (x: number, y: number, current: number[]): number[] => {
      // The NEAREST free dot inside the radius (not the first one in index
      // order), so a touch always lands on the dot it is closest to.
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

  // v7.0.5 — the grid origin in pageX/pageY space, calibrated on EVERY
  // grant from the event itself (see the header comment). null until the
  // first grant of this mount: uncalibrated samples are DROPPED, never
  // guessed — a late or missing calibration must not select wrong dots.
  const originRef = useRef<{ x: number; y: number } | null>(null);

  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  const feed = useCallback(
    (pageX: number, pageY: number, restart = false) => {
      const o = originRef.current;
      if (!o) {
        return;
      }
      const x = pageX - o.x;
      const y = pageY - o.y;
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
    [hitTest],
  );

  const onStart = useCallback(
    (e: GestureResponderEvent) => {
      if (disabled) {
        return;
      }
      const { pageX, pageY, locationX, locationY } = e.nativeEvent;
      // Same-event calibration (the touch target IS this grid — its children
      // are pointerEvents="none"): locationX/locationY are grid-local, so
      // the difference is the grid's origin in pageX-space. Guarded: if the
      // platform ever omits them, keep the previous calibration and DROP the
      // sample rather than feeding absolute coordinates.
      if (
        typeof locationX === 'number' &&
        Number.isFinite(locationX) &&
        typeof locationY === 'number' &&
        Number.isFinite(locationY)
      ) {
        originRef.current = { x: pageX - locationX, y: pageY - locationY };
      }
      feed(pageX, pageY, true);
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
        testID="pattern-grid"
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
                pointerEvents="none"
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
                pointerEvents="none"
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
