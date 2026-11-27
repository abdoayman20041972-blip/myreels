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
 * v7.0.7 — the 3×3 PATTERN grid (the shared drawing surface for the lock
 * screen and the setup sheet).
 *
 * ── THE REAL ROOT CAUSE (found by reading RN 0.88's native touch path) ──
 *
 * The field reports — «أضغط على نقطة فلا تُختار» (a pressed dot is not
 * selected), «يمرّ الخط على نقاط في الطريق فلا تُسجَّل» (mid-path dots are
 * missed), «يرسم الخط في ناحية أخرى» (the line draws somewhere else) —
 * survived three coordinate fixes (v7.0.1, v7.0.3, v7.0.5) because the
 * dominant bug was NEVER in the coordinates. It was in the gesture
 * lifecycle: a gesture that ended with FEWER than 4 dots was simply not
 * reported (correct), but its selection was ALSO never cleared — so every
 * aborted attempt, exploratory tap or accidental brush left its dots in
 * `selectedRef`. The next gesture then:
 *
 *   - could not re-select those dots (hitTest skips already-selected dots)
 *     → «أضغط على نقطة فلا تُختار»;
 *   - drew its first connector FROM a stale dot the user was not touching
 *     → «يرسم الخط في ناحية أخرى»;
 *   - submitted a pattern polluted with stale dots (≥4 total) → wrong
 *     pattern → failed unlock, and after five tries the 30 s lockout.
 *
 * The fix is one rule with Android-lock semantics: A NEW GESTURE STARTS A
 * NEW PATTERN — `onResponderGrant` clears the previous selection before
 * selecting the dot under the finger. The `key={attempt}` remount (error
 * retries) and the ↺ button stay as they were.
 *
 * ── DEFENCE IN DEPTH: triangulated, self-healing touch mapping ──
 *
 * v7.0.5's mapping (origin = grant's pageX − locationX, then pageX only)
 * is correct per the RN 0.88 sources (TouchesHelper.kt / JSTouchDispatcher.kt:
 * pageX is root-view space, constant for the whole gesture). But since the
 * field reports could not be reproduced locally, v7.0.7 additionally uses
 * BOTH pipelines per event, so either one failing alone can no longer break
 * selection:
 *
 *   L = locationX/locationY — grid-local BY CONSTRUCTION whenever the
 *       finger is on the grid: RN re-runs the hit test on every MOVE, the
 *       grid's children are pointerEvents="none", so an on-grid finger
 *       always resolves to the grid itself (verified in TouchTargetHelper).
 *   P = pageX/pageY − origin — stable root-view space (v7.0.5), used when L
 *       is absent or implausible (finger off the grid, where L belongs to an
 *       ancestor's space and no dot is hittable anyway).
 *
 * While the finger is on the grid, L wins; when L and P disagree by more
 * than HEAL_TOLERANCE the origin is re-anchored onto that event, so P
 * self-heals and off-grid extrapolation stays coherent. A device with a
 * broken pageX (stale/constant — the one failure v7.0.5 could not survive)
 * therefore still selects dots correctly through L.
 *
 * Everything else is unchanged from v7.0.3: minimum 4 linked dots
 * (PATTERN_MIN_DOTS) — a shorter drag is simply not reported; connectors
 * are thin rotated Views from the PURE patternSegment helper; the PARENT
 * remounts the grid (`key={attempt}`) to clear the drawing between failed
 * attempts.
 */

/** Plain dots and a smooth line: no ring, no panel behind the grid. */
const DOT_SIZE = 16;
const LINE_WIDTH = 5;

/** How far outside the grid (dp) a locationX is still trusted as grid-local. */
const NEAR_GRID_TOLERANCE = 32;

/** L-vs-P disagreement (dp) beyond which the origin is re-anchored onto L. */
const HEAL_TOLERANCE = 24;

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
  // Where the finger is right now (grid-local, clamped to the grid): the line
  // from the last dot follows it, so the pattern reads as being DRAWN rather
  // than snapped together dot by dot. Null when no gesture is in progress.
  const [finger, setFinger] = useState<{ x: number; y: number } | null>(null);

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

  // The grid origin in pageX/pageY space: calibrated at every grant from
  // the event itself (pageX − locationX; see the header), re-anchored on
  // any later event whose two pipelines disagree (self-healing).
  const originRef = useRef<{ x: number; y: number } | null>(null);

  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  const feed = useCallback(
    (
      pageX: number,
      pageY: number,
      locationX: number | undefined,
      locationY: number | undefined,
      restart = false,
    ): void => {
      const hasPage = Number.isFinite(pageX) && Number.isFinite(pageY);
      const o = originRef.current;
      // P — the pageX-derived point (stable space; null before calibration).
      const pX = o != null && hasPage ? pageX - o.x : null;
      const pY = o != null && hasPage ? pageY - o.y : null;
      // L — the hit-test point. Trustworthy only when it is plausibly
      // grid-local: finite and near the grid (a MOVE whose finger is off
      // the grid re-targets an ancestor, putting locationX in a foreign
      // space that can even be numerically near the grid — but off-grid
      // points select nothing, so misreading them is harmless).
      const lNear =
        locationX != null &&
        locationY != null &&
        Number.isFinite(locationX) &&
        Number.isFinite(locationY) &&
        locationX >= -NEAR_GRID_TOLERANCE &&
        locationX <= side + NEAR_GRID_TOLERANCE &&
        locationY >= -NEAR_GRID_TOLERANCE &&
        locationY <= side + NEAR_GRID_TOLERANCE;

      if (restart && lNear) {
        // GRANT: the touch target IS this grid, so L is grid-local by
        // construction — calibrate the origin from this single event.
        originRef.current = { x: pageX - (locationX as number), y: pageY - (locationY as number) };
      } else if (
        !restart &&
        lNear &&
        pX != null &&
        pY != null &&
        Math.hypot(pX - (locationX as number), pY - (locationY as number)) > HEAL_TOLERANCE
      ) {
        // MOVE with both pipelines alive but apart: trust the hit test (L)
        // and re-anchor the origin so P stays coherent for off-grid samples.
        originRef.current = { x: pageX - (locationX as number), y: pageY - (locationY as number) };
      }

      const x = lNear ? (locationX as number) : pX;
      const y = lNear ? (locationY as number) : pY;
      if (x == null || y == null) {
        // Nothing trustworthy in this sample — drop it rather than guess.
        return;
      }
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
      if (next.length > 0) {
        setFinger({
          x: Math.min(side, Math.max(0, x)),
          y: Math.min(side, Math.max(0, y)),
        });
      }
    },
    [hitTest, side],
  );

  const onStart = useCallback(
    (e: GestureResponderEvent) => {
      if (disabled) {
        return;
      }
      // v7.0.7 — THE fix: a new gesture starts a new pattern. Any selection
      // left over from an aborted (< 4 dots) attempt is dropped HERE, at
      // the touch that begins the next one, so no dot can ever be "already
      // selected" for the gesture that is starting now. (While disabled the
      // drawing is kept visible on purpose — the verify result decides it.)
      selectedRef.current = [];
      setSelected([]);
      setFinger(null);
      const { pageX, pageY, locationX, locationY } = e.nativeEvent;
      feed(pageX, pageY, locationX, locationY, true);
    },
    [disabled, feed],
  );

  const onMove = useCallback(
    (e: GestureResponderEvent) => {
      if (disabled) {
        return;
      }
      feed(e.nativeEvent.pageX, e.nativeEvent.pageY, e.nativeEvent.locationX, e.nativeEvent.locationY);
    },
    [disabled, feed],
  );

  const onEnd = useCallback(
    (e: GestureResponderEvent) => {
      if (disabled) {
        return;
      }
      feed(e.nativeEvent.pageX, e.nativeEvent.pageY, e.nativeEvent.locationX, e.nativeEvent.locationY);
      setFinger(null);
      if (selectedRef.current.length >= PATTERN_MIN_DOTS) {
        onPatternComplete(selectedRef.current);
      }
      // With < 4 dots nothing is reported; the partial drawing stays
      // visible until the NEXT touch (onStart clears it) or the ↺ button.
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
                  top: seg.midY - LINE_WIDTH / 2,
                  width: seg.length,
                  height: LINE_WIDTH,
                  borderRadius: LINE_WIDTH / 2,
                  backgroundColor: lineColor,
                  transform: [{ rotate: `${seg.angleRad}rad` }],
                }}
              />
            );
          })}
          {finger != null && selected.length > 0 ? (
            (() => {
              const last = patternDotCenter(selected[selected.length - 1], side);
              const seg = patternSegment(last.x, last.y, finger.x, finger.y);
              return (
                <View
                  key="seg-live"
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: seg.midX - seg.length / 2,
                    top: seg.midY - LINE_WIDTH / 2,
                    width: seg.length,
                    height: LINE_WIDTH,
                    borderRadius: LINE_WIDTH / 2,
                    backgroundColor: lineColor,
                    transform: [{ rotate: `${seg.angleRad}rad` }],
                  }}
                />
              );
            })()
          ) : null}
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
                    left: center.x - DOT_SIZE / 2,
                    top: center.y - DOT_SIZE / 2,
                    backgroundColor: fill ?? colors.textSecondary,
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
          setFinger(null);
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
    // v7.0.10 — THE mirror bug. The app runs RTL (Arabic), and React Native
    // SWAPS `left`/`right` in RTL (I18nManager.doLeftAndRightSwapInRTL, on by
    // default): every dot and connector here is placed with `left`, so the
    // whole drawing was painted MIRRORED horizontally while the touch
    // coordinates (locationX) stay physical. Touch the visible right-hand dot
    // and the left-hand one lit up; the line was drawn «somewhere else». No
    // coordinate fix could ever cure it. Pinning the grid's own layout
    // direction to LTR makes `left` mean left again for the whole subtree;
    // the hit-test maths (physical x) and every saved pattern are unchanged.
    direction: 'ltr',
  },
  gridDisabled: {
    opacity: 0.45,
  },
  dot: {
    position: 'absolute',
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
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
