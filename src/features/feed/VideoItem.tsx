import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import * as KeepAwake from 'expo-keep-awake';
import { ZoomableVideo } from './ZoomableVideo';
import { TopBar } from './TopBar';
import { SideActions } from './SideActions';
import { VideoInfo } from './VideoInfo';
import { ProgressBar } from './ProgressBar';
import { ErrorCard } from './ErrorCard';
import { useWatchTracker } from './useWatchTracker';
import { useFeedStoreInstance } from '@/state/feedStore';
import { decideResizeMode } from '@/domain/aspectFit';
import { effectivePlaybackRate } from '@/domain/playbackRate';
import { likedAfterDoubleTap } from '@/domain/likeRules';
import { resumePositionMs } from '@/domain/resume';
import { formatClock, formatSeekDelta, holdRate } from '@/domain/seekGestures';
import { useLibraryStore } from '@/state/libraryStore';
import { useLockStore } from '@/state/lockStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { shareVideoFile } from '@/services/share';
import { hapticLight, hapticSelect, hapticSuccess } from '@/ui/haptics';
import { Icon } from '@/ui/Icon';
import { BottomScrim } from '@/ui/Scrim';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, radius, spacing, absoluteFill, feedLayout } from '@/ui/theme';

/**
 * One feed item. Player policy (plan 6.2): only the active item plays; the next
 * item is mounted with a paused player for instant start; items outside the
 * 3-item window unmount and release their player.
 */
const SKELETON_DELAY_MS = 400;
const KEEP_AWAKE_TAG = 'feed-active';

/** Phase 5 — double-tap like burst: icon size and its centering offset. */
const HEART_ICON_SIZE = 84;
const HEART_OFFSET = -HEART_ICON_SIZE / 2;

export type VideoItemProps = {
  videoId: string;
  isActive: boolean;
  itemHeight: number;
  sourceLabel: string | null;
  onSkip: () => void;
  registerPlayer: (index: number, player: VideoPlayer | null) => void;
  index: number;
};

export function VideoItem({
  videoId,
  isActive,
  itemHeight,
  sourceLabel,
  onSkip,
  registerPlayer,
  index,
}: VideoItemProps): React.JSX.Element {
  const video = useLibraryStore((s) => s.videos.get(videoId));
  const commentCount = useLibraryStore((s) => s.commentCounts[videoId] ?? 0);
  const muted = useSettingsStore((s) => s.muted);
  const defaultSpeed = useSettingsStore((s) => s.defaultSpeed);
  const showFolderChip = useSettingsStore((s) => s.showFolderChip);
  const showFilename = useSettingsStore((s) => s.showFilename);
  const cleanMode = useUiStore((s) => s.cleanMode);
  // v3.2 — edge gestures (brightness / volume) toggle.
  const edgeGesturesEnabled = useSettingsStore((s) => s.edgeGesturesEnabled);
  // v2.1: nothing plays or sounds while the app lock overlay is up.
  const locked = useLockStore((s) => s.locked);
  const accent = useAccent();
  const window = useWindowDimensions();
  // v3.1 — audio isolation: read NON-reactively (getState) at effect-run
  // time. The activation effect below must not RE-RUN on focus changes (that
  // would autoplay on refocus); it only needs to REFUSE to start the player
  // when a re-run lands while another tab is on top.
  const feedStore = useFeedStoreInstance();

  const [isPlaying, setIsPlaying] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [ready, setReady] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [trackSize, setTrackSize] = useState<{ width: number; height: number } | null>(null);
  // v2.2 — bottom info block metrics (block + folder chip heights) used to
  // raise the side action rail so «المزيد» meets the folder-name row.
  const [infoBlockH, setInfoBlockH] = useState(0);
  const [infoChipH, setInfoChipH] = useState<number | null>(null);
  // Phase 6 — playback-power gesture indicators: the temporary hold rate
  // label (null = not holding) and the live seek preview.
  const [holdLabel, setHoldLabel] = useState<string | null>(null);
  const [seekPreview, setSeekPreview] = useState<{ fromMs: number; targetMs: number } | null>(null);
  const viewRef = useRef<VideoView | null>(null);
  // Phase 4 — resume long videos: latest video row for the statusChange
  // listener (its effect only re-runs on [player], so a closure would go
  // stale after a store update), and a once-per-video resume latch so the
  // seek fires exactly on the first readyToPlay.
  const videoRef = useRef(video);
  const resumedRef = useRef(false);
  const centerOpacity = useRef(new Animated.Value(0)).current;
  // Phase 5 — double-tap-to-like burst (position + scale + fade).
  const heartX = useRef(new Animated.Value(0)).current;
  const heartY = useRef(new Animated.Value(0)).current;
  const heartScale = useRef(new Animated.Value(0.3)).current;
  const heartOpacity = useRef(new Animated.Value(0)).current;

  const player = useVideoPlayer(
    video ? { uri: video.uri } : null,
    (p) => {
      p.loop = true;
      p.muted = useSettingsStore.getState().muted;
      p.preservesPitch = true;
      p.timeUpdateEventInterval = 0.5;
      // v3.2 — explicit buffering policy (the defaults starve high-bitrate
      // local files while two neighbors preload): buffer a fat 30s forward
      // window, resume after just 1.5s of buffer, and prioritize TIME over
      // the byte-size threshold so 4K files are not throttled by their size.
      p.bufferOptions = {
        preferredForwardBufferDuration: 30,
        minBufferForPlayback: 1.5,
        prioritizeTimeOverSizeThreshold: true,
      };
    },
  );

  // Register/unregister for sheet pause/resume control.
  useEffect(() => {
    if (player) {
      registerPlayer(index, player);
    }
    return () => registerPlayer(index, null);
  }, [player, index, registerPlayer]);

  // Player event wiring (refs, no stale closures).
  useEffect(() => {
    if (!player) {
      return;
    }
    const statusSub = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay') {
        setReady(true);
        setHasError(false);
        const track = player.videoTrack;
        if (track && track.size.width > 0) {
          setTrackSize({ width: track.size.width, height: track.size.height });
        }
        // Phase 4 — continue watching: on the FIRST ready of this video,
        // jump to the stored position when the resume policy allows it
        // (long video, meaningful progress, not essentially finished).
        // Applied to preloaded neighbors too, so swiping to them starts
        // at their saved spot. Short clips are untouched (policy gates).
        if (!resumedRef.current) {
          resumedRef.current = true;
          const v = videoRef.current;
          if (v) {
            const actualDurationMs =
              (Number.isFinite(player.duration) && player.duration > 0
                ? player.duration * 1000
                : 0) || v.duration_ms;
            const pos = resumePositionMs(v.watched_ms, actualDurationMs, v.is_seen === 1);
            if (pos != null && pos > 0) {
              player.currentTime = pos / 1000;
            }
          }
        }
      } else if (status === 'error') {
        setHasError(true);
        setIsPlaying(false);
      }
    });
    const playingSub = player.addListener('playingChange', ({ isPlaying: playing }) => {
      setIsPlaying(playing);
    });
    return () => {
      statusSub.remove();
      playingSub.remove();
    };
  }, [player]);

  // Keep the resume listener's view of the row fresh, and re-arm the
  // once-per-video latch when the underlying video changes.
  useEffect(() => {
    videoRef.current = video;
  }, [video]);

  // Reset per-video visual state when the underlying video changes.
  useEffect(() => {
    setHasError(false);
    setReady(false);
    setTrackSize(null);
    resumedRef.current = false;
    heartOpacity.setValue(0); // Phase 5: never leak a burst into the next video
  }, [videoId, heartOpacity]);

  // Active playback control: apply rate + mute, play/pause.
  // Rate = the video's own pick if customized, else the global default speed.
  // v3.1 (audio isolation): play() is gated on the SCREEN FOCUS too — the
  // home-tab feed stays mounted behind Folders/Settings, and a re-run of
  // this effect while blurred (default-speed change, hide-watched rebuild,
  // unlock transition) used to restart hidden audio. Pause stays handled by
  // FeedScreen's blur/background logic.
  // v3.1 (private-video hardening): `video.uri` is a dependency now — marking
  // a video «خاص بالتطبيق» swaps content:// for a sandbox file:// uri and
  // useVideoPlayer replaces the source; the loop/pitch/mute/rate props are
  // re-asserted afterwards so playback continues seamlessly with sound.
  const effectiveRate = useMemo(
    () => (video ? effectivePlaybackRate(video.playback_rate, video.playback_rate_custom, defaultSpeed) : 1),
    [video, defaultSpeed],
  );
  useEffect(() => {
    if (!player || !video) {
      return;
    }
    if (isActive && !locked && feedStore.getState().screenFocused) {
      // Re-apply the creation props too: a source replace (app-only toggle)
      // must not leave a stale loop/pitch/update-interval/buffer policy
      // behind.
      player.loop = true;
      player.preservesPitch = true;
      player.timeUpdateEventInterval = 0.5;
      player.bufferOptions = {
        preferredForwardBufferDuration: 30,
        minBufferForPlayback: 1.5,
        prioritizeTimeOverSizeThreshold: true,
      };
      player.playbackRate = effectiveRate;
      player.muted = useSettingsStore.getState().muted;
      void player.play();
    } else {
      player.pause();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, locked, player, videoId, video?.uri, effectiveRate]);

  // Live updates: speed (per video or global default) + global mute (plan 5.8/5.9).
  useEffect(() => {
    if (player && isActive) {
      player.playbackRate = effectiveRate;
    }
  }, [player, isActive, effectiveRate]);

  // Live mute updates (plan 5.8/5.9). v3.1: `video?.uri` re-asserts the
  // session mute right after a source replace (app-only toggle), which is
  // exactly the moment a private video's sound could otherwise slip.
  useEffect(() => {
    if (player && isActive) {
      player.muted = muted;
    }
  }, [player, isActive, muted, video?.uri]);

  // Keep awake while a video plays (plan 6.1).
  useEffect(() => {
    if (isActive && isPlaying) {
      KeepAwake.activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
      return () => {
        KeepAwake.deactivateKeepAwake(KEEP_AWAKE_TAG);
      };
    }
    return undefined;
  }, [isActive, isPlaying]);

  // v2.3.2 — background pause/resume moved UP to FeedScreen: the screen focus
  // decides whether playback may resume on return (never behind another tab),
  // and the root layout re-mutes the session there.

  // Skeleton only if first frame takes > 400ms.
  useEffect(() => {
    if (!isActive || ready) {
      setShowSkeleton(false);
      return;
    }
    const timer = setTimeout(() => setShowSkeleton(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isActive, ready, videoId]);

  // Center play icon fades in on pause, out on play. Hidden while seeking —
  // the drag pauses the player, and a play button under the time bubble
  // would read as "tap to resume the scrub" (Phase 6).
  useEffect(() => {
    Animated.timing(centerOpacity, {
      toValue: isActive && !isPlaying && !hasError && seekPreview == null ? 1 : 0,
      duration: 150,
      useNativeDriver: true,
    }).start();
  }, [isActive, isPlaying, hasError, seekPreview, centerOpacity]);

  // Phase 6 — leaving the active slot mid-gesture does not always deliver
  // the gesture's terminal callback (the gesture tree is rebuilt when the
  // handlers are swapped for null). Clear the indicators here; the playback
  // rate self-heals because the activation effect re-applies effectiveRate.
  useEffect(() => {
    if (!isActive) {
      setHoldLabel(null);
      setSeekPreview(null);
    }
  }, [isActive]);

  useWatchTracker(video ? videoId : null, player, isActive);

  const togglePlayPause = useCallback(() => {
    if (!player || hasError) {
      return;
    }
    if (player.playing) {
      player.pause();
    } else {
      void player.play();
    }
  }, [player, hasError]);

  const contentFit = useMemo(() => {
    if (!video) {
      return 'cover' as const;
    }
    const width = trackSize?.width ?? video.width ?? 0;
    const height = trackSize?.height ?? video.height ?? 0;
    if (width <= 0 || height <= 0) {
      return 'cover' as const;
    }
    return decideResizeMode(width, height, window.width, itemHeight > 0 ? itemHeight : window.height);
  }, [video, trackSize, window.width, window.height, itemHeight]);

  const isLandscapeVideo = useMemo(() => {
    if (!video) {
      return false;
    }
    const width = trackSize?.width ?? video.width ?? 0;
    const height = trackSize?.height ?? video.height ?? 0;
    return width > height;
  }, [video, trackSize]);

  // v2.2 — the action rail's bottom edge: with the folder chip visible it is
  // raised so the last label (المزيد) shares the chip's text baseline; with
  // filename only, it meets the filename row; with no info block it keeps
  // the old clearance.
  const actionsBottom = useMemo(() => {
    // v2.3.2 — the info block sits right above the progress bar now, so the
    // rail's baseline tracks the block's own bottom edge (infoBottomInset).
    const base = feedLayout.infoBottomInset;
    if (cleanMode || hasError || (!showFolderChip && !showFilename)) {
      return base;
    }
    if (showFolderChip && sourceLabel != null && infoChipH != null && infoBlockH > 0) {
      return base + infoBlockH - infoChipH + feedLayout.chipBaselineFudge;
    }
    return base;
  }, [cleanMode, hasError, showFolderChip, showFilename, sourceLabel, infoChipH, infoBlockH]);

  const handleShare = useCallback(() => {
    if (!video) {
      return;
    }
    const ui = useUiStore.getState();
    ui.setShareBusy(true);
    void shareVideoFile(video, { dialogTitle: strings.share }).then((outcome) => {
      ui.setShareBusy(false);
      if (outcome === 'ok') {
        hapticSuccess();
        ui.showToast(strings.shareDoneToast);
      } else if (outcome === 'error') {
        ui.showToast(strings.shareFailedToast);
      }
    });
  }, [video]);

  // Phase 5 — double-tap-to-like: a big accent heart bursts at the finger.
  // Repeated taps on an already-liked video replay the burst WITHOUT
  // unliking (likedAfterDoubleTap); only the heart button can unlike.
  const burstHeart = useCallback(
    (x: number, y: number) => {
      heartX.setValue(x + HEART_OFFSET);
      heartY.setValue(y + HEART_OFFSET);
      heartScale.setValue(0.3);
      heartOpacity.setValue(0);
      Animated.sequence([
        Animated.parallel([
          Animated.spring(heartScale, { toValue: 1.15, friction: 5, useNativeDriver: true }),
          Animated.timing(heartOpacity, { toValue: 1, duration: 90, useNativeDriver: true }),
        ]),
        Animated.timing(heartScale, { toValue: 1, duration: 90, useNativeDriver: true }),
        Animated.delay(340),
        Animated.timing(heartOpacity, { toValue: 0, duration: 240, useNativeDriver: true }),
      ]).start();
    },
    [heartX, heartY, heartScale, heartOpacity],
  );

  const handleDoubleTap = useCallback(
    (x: number, y: number) => {
      burstHeart(x, y);
      hapticLight();
      const v = videoRef.current;
      if (v && v.liked !== likedAfterDoubleTap(v.liked)) {
        void useLibraryStore.getState().toggleLike(videoId);
      }
    },
    [burstHeart, videoId],
  );

  // Phase 6 — press-and-hold speed boost: swap the rate while the finger
  // stays down, restore it on release. Only while actually playing (holding
  // a paused video must not look like a promise of 2x).
  const handleHoldStart = useCallback(() => {
    if (!player || !isActive || hasError || !player.playing) {
      return;
    }
    const rate = holdRate(effectiveRate);
    player.playbackRate = rate;
    setHoldLabel(`${rate}x`);
    hapticSelect();
  }, [player, isActive, hasError, effectiveRate]);

  const handleHoldEnd = useCallback(() => {
    setHoldLabel(null);
    if (player && isActive) {
      player.playbackRate = effectiveRate;
    }
  }, [player, isActive, effectiveRate]);

  // Phase 6 — seek drag indicators (the gesture layer owns the player).
  const handleSeekStart = useCallback((startMs: number) => {
    setSeekPreview({ fromMs: startMs, targetMs: startMs });
  }, []);

  const handleSeekUpdate = useCallback((targetMs: number) => {
    setSeekPreview((prev) => (prev ? { ...prev, targetMs } : prev));
  }, []);

  const handleSeekEnd = useCallback(() => {
    setSeekPreview(null);
  }, []);

  if (!video) {
    return <View style={{ height: itemHeight, backgroundColor: colors.background }} />;
  }

  return (
    <View style={[styles.item, { height: itemHeight }]}>
      {hasError ? (
        <ErrorCard
          onSkip={onSkip}
          onRetry={() => {
            setHasError(false);
            if (player) {
              player.currentTime = 0;
              void player.play();
            }
          }}
        />
      ) : (
        <ZoomableVideo
          player={player}
          contentFit={contentFit}
          onSingleTap={togglePlayPause}
          onDoubleTap={isActive ? handleDoubleTap : null}
          onHoldStart={isActive ? handleHoldStart : null}
          onHoldEnd={isActive ? handleHoldEnd : null}
          onSeekStart={isActive ? handleSeekStart : null}
          onSeekUpdate={isActive ? handleSeekUpdate : null}
          onSeekEnd={isActive ? handleSeekEnd : null}
          videoKey={videoId}
          viewRef={viewRef}
          edgeGesturesEnabled={edgeGesturesEnabled}
          accentColor={accent}
        />
      )}

      {showSkeleton && !ready && !hasError ? (
        <View style={styles.skeleton} pointerEvents="none">
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      ) : null}

      {/* v2.1 — bottom scrim + info block (folder chip above the video name).
          Replaces the old bare filename caption. */}
      {!cleanMode && !hasError ? (
        <>
          <BottomScrim />
          <VideoInfo
            folderName={sourceLabel}
            filename={video.filename}
            showFolderChip={showFolderChip}
            showFilename={showFilename}
            appOnly={video.is_private === 1}
            onBlockHeight={setInfoBlockH}
            onChipHeight={setInfoChipH}
          />
        </>
      ) : null}

      {/* Center translucent play icon (Phase 3: Ionicons glyph instead of a
          text triangle — the ▶ codepoint renders with inconsistent metrics
          across device fonts) */}
      <Animated.View style={[styles.centerIcon, { opacity: centerOpacity }]} pointerEvents="none">
        <View style={styles.centerIconCircle}>
          <View style={styles.centerIconGlyph}>
            <Icon name="play" size={38} color={colors.text} />
          </View>
        </View>
      </Animated.View>

      {/* Phase 5 — double-tap like burst. Deliberately OUTSIDE the clean-mode
          gating: the gesture lives on the video surface (always active), so
          its feedback must be visible in clean mode too. */}
      <Animated.View
        style={[
          styles.heartBurst,
          {
            opacity: heartOpacity,
            transform: [{ translateX: heartX }, { translateY: heartY }, { scale: heartScale }],
          },
        ]}
        pointerEvents="none"
      >
        <Icon name="heart" size={HEART_ICON_SIZE} color={accent} />
      </Animated.View>

      {/* Phase 6 — hold-to-boost pill ("2x" while the finger stays down).
          Outside the clean-mode gating for the same reason as the burst. */}
      {holdLabel ? (
        <View style={styles.holdWrap} pointerEvents="none">
          <View style={styles.holdPill}>
            <Icon name="play-forward" size={16} color={accent} />
            <Text style={styles.holdText}>{holdLabel}</Text>
          </View>
        </View>
      ) : null}

      {/* Phase 6 — seek bubble: the target clock with the signed delta from
          where the drag began. */}
      {seekPreview ? (
        <View style={styles.seekWrap} pointerEvents="none">
          <View style={styles.seekBubble}>
            <Text style={styles.seekTarget}>{formatClock(seekPreview.targetMs)}</Text>
            <Text style={styles.seekDelta}>
              {formatSeekDelta(seekPreview.targetMs - seekPreview.fromMs)}{' '}
              {strings.secondsShort}
            </Text>
          </View>
        </View>
      ) : null}

      {!cleanMode && !hasError ? (
        <>
          <TopBar
            playbackRate={effectiveRate}
            muted={muted}
            onSpeedPress={() => useUiStore.getState().openSheet('speed', videoId)}
            onMutePress={() => void useSettingsStore.getState().setMuted(!muted)}
          />
          {isActive ? (
            <>
              <SideActions
                liked={video.liked === 1}
                commentCount={commentCount}
                bottomOffset={actionsBottom}
                onLike={() => void useLibraryStore.getState().toggleLike(videoId)}
                onComments={() => useUiStore.getState().openSheet('comments', videoId)}
                onShare={handleShare}
                onCleanMode={() => useUiStore.getState().toggleCleanMode()}
                onMore={() => useUiStore.getState().openSheet('more', videoId)}
                onFullscreen={
                  isLandscapeVideo ? () => void viewRef.current?.enterFullscreen() : null
                }
              />
              <View style={styles.progressWrap} pointerEvents="box-none">
                <ProgressBar player={player} fallbackDurationMs={video.duration_ms} />
              </View>
            </>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  item: {
    width: '100%',
    backgroundColor: colors.background,
    overflow: 'hidden',
  },
  skeleton: {
    ...absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerIcon: {
    ...absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerIconCircle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerIconGlyph: {
    // Optical centering: the play triangle's visual mass sits left of its
    // geometric center, so it needs a small nudge to the right.
    marginLeft: 4,
  },
  heartBurst: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: HEART_ICON_SIZE,
    height: HEART_ICON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  holdWrap: {
    position: 'absolute',
    top: '18%',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  holdPill: {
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
  holdText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
  },
  seekWrap: {
    ...absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seekBubble: {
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
  seekTarget: {
    direction: 'ltr', // clock digits must not reflow under the RTL locale
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.title,
  },
  seekDelta: {
    direction: 'ltr', // signed number first, unit second — stable order
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
  progressWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.md,
    paddingBottom: 8,
  },
});
