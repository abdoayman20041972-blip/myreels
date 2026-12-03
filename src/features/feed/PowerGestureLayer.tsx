import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { VideoPlayer } from 'expo-video';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS, useSharedValue } from 'react-native-reanimated';
import {
  SCRUB_COMMIT_WALL_MIN_MS,
  SEEK_RTL,
  holdRate,
  scrubCommitDeltaMs,
  scrubToleranceSec,
  seekSpanMs,
  seekTargetMs,
  smoothScrubMs,
} from '@/domain/seekGestures';
import { canBeginHoldBoost, canBeginSeekDrag } from '@/domain/gestureGates';
import { effectivePlaybackRate } from '@/domain/playbackRate';
import { useFeedStore, useFeedStoreInstance } from '@/state/feedStore';
import { useLibraryStore } from '@/state/libraryStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { useGestureOverlayStore } from '@/state/gestureOverlayStore';
import { useLockStore } from '@/state/lockStore';
import { hapticSelect } from '@/ui/haptics';
import { Icon } from '@/ui/Icon';
import { playerColors as colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';
import { useAccent } from '@/ui/useAccent';
import { SeekBubble } from './SeekBubble';
import type { PlayerRegistry } from './types';

/**
 * v3.6 — the feed-level POWER GESTURE layer (hold-to-boost / horizontal seek),
 * hoisted OUT of the per-item ZoomableVideo.
 *
 * 1. HOLD NEVER FIRED. The old tree composed the power gestures as
 *    Exclusive(seek, longPress). RNGH's Exclusive is ORDERED — every gesture
 *    waits for the ones BEFORE it to fail ("Every group gets to wait for all
 *    groups before it", gestureComposition.ts). A still finger never fails
 *    the seek pan (it just sits in BEGAN), so the long-press could never
 *    activate anywhere on the screen. Here the hold is OUTSIDE the drag's
 *    Exclusive chain (plain Simultaneous) and only cross-blocks it through
 *    refs, so a still press boosts the moment HOLD_MIN_DURATION_MS elapses.
 *
 * 2. One layer instead of one per item: the gestures drive the ACTIVE player
 *    through the screen's player registry, so inactive neighbors no longer
 *    build three dead gesture trees each, and the overlays (seek bubble, 2x
 *    pill) render exactly once per feed.
 *
 * Tap windows: the item-level single tap must give up BEFORE the hold can
 * fire (ZoomableVideo taps use maxDuration 220 < HOLD 270), otherwise a
 * 250 ms press would both flash the boost and toggle play/pause.
 *
 * v8.1.1 — the edge brightness/volume drag is REMOVED: a drag on the thin
 * left/right strips could take the media volume to complete silence, and a
 * press at the top edge cut the sound. The seek and the hold are untouched.
 */

/** Hold: YouTube-like press-and-hold boost. 270 ms — after the tap window. */
export const HOLD_MIN_DURATION_MS = 270;
/** Generous in POINTS (density-independent): a resting finger survives. */
const HOLD_MAX_DISTANCE = 60;

const SEEK_ACTIVATE_OFFSET_X = 15;
const SEEK_FAIL_OFFSET_Y = 20;
/** Bubble + bar refresh during a scrub: 16 ms (~60 Hz; was 40 ms). The bar glides between updates. (old note: 40 ms (~25 Hz) — the old 80 ms made the
 *  time readout visibly step while the finger moved. The store update only
 *  re-renders the tiny SeekBubble leaf, so the faster cadence is free. */
const SEEK_UPDATE_INTERVAL_MS = 16;

function nowMs(): number {
  return Date.now();
}

type PowerGestureLayerProps = {
  /** The screen-local player registry (FeedScreen owns it). */
  players: PlayerRegistry;
  children: ReactNode;
};

export function PowerGestureLayer({
  players,
  children,
}: PowerGestureLayerProps): React.JSX.Element {
  const store = useFeedStoreInstance();
  const activeIndex = useFeedStore((s) => s.activeIndex);
  const locked = useLockStore((s) => s.locked);
  // The touch lock (8.0.1): while on, no drag, seek or hold may start.
  const touchLocked = useUiStore((s) => s.touchLocked);

  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });

  // The cross-gesture flags mirrored into shared values so the UI-thread
  // worklets can see them (the seek/hold callbacks below run on JS and also
  // write these; plain refs are invisible to worklets).
  const holdActiveSv = useSharedValue(false);
  const seekActiveSv = useSharedValue(false);

  const getActivePlayer = useCallback((): VideoPlayer | null => {
    return players.get(store.getState().activeIndex) ?? null;
  }, [players, store]);

  /** The active video's effective rate (its own pick or the global default). */
  const activeEffectiveRate = useCallback((): number => {
    const id = store.getState().queue[store.getState().activeIndex];
    const video = id ? useLibraryStore.getState().videos.get(id) : undefined;
    if (!video) {
      return 1;
    }
    return effectivePlaybackRate(
      video.playback_rate,
      video.playback_rate_custom,
      useSettingsStore.getState().defaultSpeed,
    );
  }, [store]);

  // ---- mutual-exclusion bookkeeping (plain refs — everything runs on JS) ----
  const holdBegunRef = useRef(false);
  const seekBegunRef = useRef(false);
  const seekStartMsRef = useRef(0);
  const seekDurationMsRef = useRef(0);
  const seekSpanRef = useRef(0);
  const seekWasPlayingRef = useRef(false);
  const seekLastCommitMsRef = useRef(0);
  const seekLastCommitWallMsRef = useRef(0);
  const seekLastTargetRef = useRef(0);
  const seekLastRawRef = useRef(0);
  const seekLastUpdateWallMsRef = useRef(0);

  // Leaving the active slot mid-gesture (queue rebuild, delete, hide) must
  // not leak a frozen pager or a stale bubble — the per-item handlers that
  // used to guarantee the terminal callback are gone.
  useEffect(() => {
    useGestureOverlayStore.getState().setSeek(null);
    useGestureOverlayStore.getState().setHold(null);
    holdBegunRef.current = false;
    holdActiveSv.value = false;
    seekBegunRef.current = false;
    seekActiveSv.value = false;
    store.getState().setScrollEnabled(true);
    // Deps note: the shared values are MUTABLE BOXES this effect only writes
    // (never reads) — they must stay OUT of the deps. In production they are
    // stable per component anyway, but the jest reanimated stub hands back a
    // fresh object every render, which would re-run this reset on every
    // re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, store]);

  // 8.0.1 — turning the touch lock on mid-gesture must not leave a boost, a
  // seek bubble or a frozen pager half-alive. RNGH finalizes a gesture that
  // gets disabled, but this does not rely on it.
  useEffect(() => {
    if (!touchLocked) {
      return;
    }
    const wasHold = holdBegunRef.current;
    const wasSeek = seekBegunRef.current;
    if (!wasHold && !wasSeek) {
      return; // nothing in flight: leave the pager and the overlays alone
    }
    const player = getActivePlayer();
    if (wasHold && player) {
      player.playbackRate = activeEffectiveRate();
    }
    if (wasSeek && player) {
      player.scrubbingModeOptions = { scrubbingModeEnabled: false };
      player.seekTolerance = { toleranceBefore: 0, toleranceAfter: 0 };
      player.currentTime = seekLastRawRef.current / 1000;
      if (seekWasPlayingRef.current) {
        void player.play();
      }
    }
    holdBegunRef.current = false;
    holdActiveSv.value = false;
    seekBegunRef.current = false;
    seekActiveSv.value = false;
    useGestureOverlayStore.getState().setHold(null);
    useGestureOverlayStore.getState().setSeek(null);
    // A zoomed surface keeps owning the pager (it froze it on purpose).
    if (!useGestureOverlayStore.getState().isZoomed) {
      store.getState().setScrollEnabled(true);
    }
    // Shared values and refs are write-only mutable boxes here (see above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touchLocked]);

  // ---- hold-to-boost ----
  const longPress = useMemo(
    () =>
      Gesture.LongPress()
        .enabled(!touchLocked)
        .runOnJS(true)
        .minDuration(HOLD_MIN_DURATION_MS)
        .maxDistance(HOLD_MAX_DISTANCE)
        .numberOfPointers(1)
        .shouldCancelWhenOutside(false)
        .onStart(() => {
          // v6.10.x (V-05) — zoomed surfaces own their touches: a pinch or a
          // zoom-pan must never become a 2x/3x/4x boost.
          if (
            !canBeginHoldBoost(
              seekBegunRef.current,
              useGestureOverlayStore.getState().isZoomed,
            )
          ) {
            return;
          }
          const player = getActivePlayer();
          if (!player || !player.playing || locked) {
            return; // holding a paused video must not promise 2x
          }
          const rate = holdRate(activeEffectiveRate());
          player.playbackRate = rate;
          useGestureOverlayStore.getState().setHold(rate);
          holdBegunRef.current = true;
          holdActiveSv.value = true; // visible to the seek worklet
          store.getState().setScrollEnabled(false);
          hapticSelect();
        })
        .onFinalize(() => {
          // Fires on release AND cancellation — exactly-once cleanup.
          if (holdBegunRef.current) {
            holdBegunRef.current = false;
            holdActiveSv.value = false;
            useGestureOverlayStore.getState().setHold(null);
            const player = getActivePlayer();
            if (player) {
              player.playbackRate = activeEffectiveRate();
            }
          }
          if (!seekBegunRef.current) {
            store.getState().setScrollEnabled(true);
          }
        }),
    [getActivePlayer, activeEffectiveRate, locked, store, holdActiveSv, touchLocked],
  );

  // ---- horizontal seek (RTL: toward the physical LEFT seeks FORWARD) ----
  const seek = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!touchLocked)
        .runOnJS(true)
        // v6.10.x (V-05) — a two-finger touch is a pinch, never a scrub:
        // without the cap the second finger of a pinch could activate the
        // seek and pause the video mid-zoom.
        .maxPointers(1)
        .activeOffsetX([-SEEK_ACTIVATE_OFFSET_X, SEEK_ACTIVATE_OFFSET_X])
        .failOffsetY([-SEEK_FAIL_OFFSET_Y, SEEK_FAIL_OFFSET_Y])
        .onStart(() => {
          // v6.10.x (V-05) — while the surface is zoomed a horizontal drag
          // pans the frame; the scrub must stay dormant (and a boost owns
          // the touch anyway).
          if (
            !canBeginSeekDrag(
              holdBegunRef.current,
              useGestureOverlayStore.getState().isZoomed,
            )
          ) {
            return;
          }
          const player = getActivePlayer();
          if (!player) {
            return;
          }
          const durationMs =
            Number.isFinite(player.duration) && player.duration > 0 ? player.duration * 1000 : 0;
          const span = seekSpanMs(durationMs);
          if (span <= 0) {
            return; // no trustworthy duration — the drag stays a no-op
          }
          seekBegunRef.current = true;
          seekActiveSv.value = true; // visible to the hold worklet
          seekStartMsRef.current = Math.max(0, player.currentTime * 1000);
          seekDurationMsRef.current = durationMs;
          seekSpanRef.current = span;
          seekLastTargetRef.current = seekStartMsRef.current;
          seekLastRawRef.current = seekStartMsRef.current;
          seekLastCommitMsRef.current = seekStartMsRef.current;
          seekLastCommitWallMsRef.current = nowMs();
          seekLastUpdateWallMsRef.current = 0;
          seekWasPlayingRef.current = player.playing;
          player.pause();
          // Scrubbing mode + a loose tolerance: the native player drops stale
          // seeks and lands on a near frame fast. Release seeks exactly.
          player.seekTolerance = {
            toleranceBefore: scrubToleranceSec(durationMs),
            toleranceAfter: scrubToleranceSec(durationMs),
          };
          player.scrubbingModeOptions = { scrubbingModeEnabled: true }; // scrubbing is not watching — the tracker sees no time
          store.getState().setScrollEnabled(false); // a diagonal drag must not flip the video
          useGestureOverlayStore.getState().setSeek({
            fromMs: seekStartMsRef.current,
            targetMs: seekStartMsRef.current,
          });
        })
        .onUpdate((event) => {
          if (!seekBegunRef.current) {
            return;
          }
          const player = getActivePlayer();
          if (!player) {
            return;
          }
          const raw = seekTargetMs(
            seekStartMsRef.current,
            event.translationX,
            containerSize.width,
            seekDurationMsRef.current,
            seekSpanRef.current,
            SEEK_RTL,
          );
          seekLastRawRef.current = raw; // release lands on the finger, not the eased value
          const target = smoothScrubMs(seekLastTargetRef.current, raw);
          const changed = target !== seekLastTargetRef.current;
          seekLastTargetRef.current = target;
          const now = nowMs();
          if (changed && now - seekLastUpdateWallMsRef.current >= SEEK_UPDATE_INTERVAL_MS) {
            seekLastUpdateWallMsRef.current = now;
            const state = useGestureOverlayStore.getState();
            if (state.seek) {
              state.setSeek({ fromMs: state.seek.fromMs, targetMs: target });
            }
          }
          if (
            Math.abs(target - seekLastCommitMsRef.current) >=
              scrubCommitDeltaMs(seekDurationMsRef.current) &&
            now - seekLastCommitWallMsRef.current >= SCRUB_COMMIT_WALL_MIN_MS
          ) {
            seekLastCommitMsRef.current = target;
            seekLastCommitWallMsRef.current = now;
            player.currentTime = target / 1000; // live frame preview
          }
        })
        .onFinalize(() => {
          if (!seekBegunRef.current) {
            return; // failed before activation — nothing to clean up
          }
          seekBegunRef.current = false;
          seekActiveSv.value = false;
          const player = getActivePlayer();
          if (player) {
            player.scrubbingModeOptions = { scrubbingModeEnabled: false };
            player.seekTolerance = { toleranceBefore: 0, toleranceAfter: 0 };
            player.currentTime = seekLastRawRef.current / 1000;
            if (seekWasPlayingRef.current) {
              void player.play();
            }
          }
          store.getState().setScrollEnabled(true);
          useGestureOverlayStore.getState().setSeek(null);
        }),
    [getActivePlayer, store, containerSize.width, seekActiveSv, touchLocked],
  );

  // The hold lives OUT of the seek's chain (see the header) and cross-blocks
  // it through refs/shared values only.
  const gesture = useMemo(() => Gesture.Simultaneous(seek, longPress), [seek, longPress]);

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={layerStyles.fill}
        collapsable={false}
        testID="power-gesture-root"
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setContainerSize((prev) =>
            prev.width === width && prev.height === height ? prev : { width, height },
          );
        }}
      >
        {children}
        {/* Overlays render exactly once per feed (they used to multiply per
            mounted item — the v3.3 bubble appeared on every neighbor too). */}
        <SeekBubble />
        <HoldPill />
      </View>
    </GestureDetector>
  );
}

const layerStyles = StyleSheet.create({
  fill: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
});

/** v3.6 — the "2x" boost pill as an isolated leaf (store-driven). */
function HoldPill(): React.JSX.Element | null {
  const hold = useGestureOverlayStore((s) => s.hold);
  // Deep-audit P2-3 — follow the USER'S accent (the layer's other overlays
  // do); the hardcoded colors.accent ignored the customization.
  const accent = useAccent();
  if (hold == null) {
    return null;
  }
  return (
    <View style={holdStyles.wrap} pointerEvents="none">
      <View style={holdStyles.pill}>
        {/* Fast-forward reads toward the LEFT under RTL: Icon's flipX mirrors
            the (authored right-pointing) glyph only when I18nManager.isRTL
            actually holds, so an LTR locale keeps the original glyph. */}
        <Icon name="play-forward" size={16} color={accent} flipX />
        <Text style={holdStyles.text}>{hold}x</Text>
      </View>
    </View>
  );
}

const holdStyles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: '18%',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  pill: {
    direction: 'ltr', // keep icon-then-rate order stable under the RTL locale
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(18,18,20,0.75)',
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  text: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
  },
});
