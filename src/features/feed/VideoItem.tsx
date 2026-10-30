import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import * as KeepAwake from 'expo-keep-awake';
import { ZoomableVideo } from './ZoomableVideo';
import { TopBar } from './TopBar';
import { SideActions } from './SideActions';
import { ProgressBar } from './ProgressBar';
import { ErrorCard } from './ErrorCard';
import { useWatchTracker } from './useWatchTracker';
import { decideResizeMode } from '@/domain/aspectFit';
import { effectivePlaybackRate } from '@/domain/playbackRate';
import { resumePositionMs } from '@/domain/resume';
import { useLibraryStore } from '@/state/libraryStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { shareVideoFile } from '@/services/share';
import { hapticSuccess } from '@/ui/haptics';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, spacing, absoluteFill } from '@/ui/theme';

/**
 * One feed item. Player policy (plan 6.2): only the active item plays; the next
 * item is mounted with a paused player for instant start; items outside the
 * 3-item window unmount and release their player.
 */
const SKELETON_DELAY_MS = 400;
const KEEP_AWAKE_TAG = 'feed-active';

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
  const cleanMode = useUiStore((s) => s.cleanMode);
  const window = useWindowDimensions();

  const [isPlaying, setIsPlaying] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [ready, setReady] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [trackSize, setTrackSize] = useState<{ width: number; height: number } | null>(null);
  const viewRef = useRef<VideoView | null>(null);
  const wasPlayingRef = useRef(false);
  // Phase 4 — resume long videos: latest video row for the statusChange
  // listener (its effect only re-runs on [player], so a closure would go
  // stale after a store update), and a once-per-video resume latch so the
  // seek fires exactly on the first readyToPlay.
  const videoRef = useRef(video);
  const resumedRef = useRef(false);
  const centerOpacity = useRef(new Animated.Value(0)).current;

  const player = useVideoPlayer(
    video ? { uri: video.uri } : null,
    (p) => {
      p.loop = true;
      p.muted = useSettingsStore.getState().muted;
      p.preservesPitch = true;
      p.timeUpdateEventInterval = 0.5;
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
  }, [videoId]);

  // Active playback control: apply rate + mute, play/pause.
  // Rate = the video's own pick if customized, else the global default speed.
  const effectiveRate = useMemo(
    () => (video ? effectivePlaybackRate(video.playback_rate, video.playback_rate_custom, defaultSpeed) : 1),
    [video, defaultSpeed],
  );
  useEffect(() => {
    if (!player || !video) {
      return;
    }
    if (isActive) {
      player.playbackRate = effectiveRate;
      player.muted = useSettingsStore.getState().muted;
      void player.play();
    } else {
      player.pause();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, player, videoId, effectiveRate]);

  // Live updates: speed (per video or global default) + global mute (plan 5.8/5.9).
  useEffect(() => {
    if (player && isActive) {
      player.playbackRate = effectiveRate;
    }
  }, [player, isActive, effectiveRate]);

  useEffect(() => {
    if (player && isActive) {
      player.muted = muted;
    }
  }, [player, isActive, muted]);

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

  // Pause on background; resume only if it was playing (plan 6.2).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (!player || !isActive) {
        return;
      }
      if (state !== 'active') {
        wasPlayingRef.current = player.playing;
        player.pause();
      } else if (wasPlayingRef.current) {
        wasPlayingRef.current = false;
        void player.play();
      }
    });
    return () => sub.remove();
  }, [player, isActive]);

  // Skeleton only if first frame takes > 400ms.
  useEffect(() => {
    if (!isActive || ready) {
      setShowSkeleton(false);
      return;
    }
    const timer = setTimeout(() => setShowSkeleton(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isActive, ready, videoId]);

  // Center play icon fades in on pause, out on play.
  useEffect(() => {
    Animated.timing(centerOpacity, {
      toValue: isActive && !isPlaying && !hasError ? 1 : 0,
      duration: 150,
      useNativeDriver: true,
    }).start();
  }, [isActive, isPlaying, hasError, centerOpacity]);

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
          videoKey={videoId}
          viewRef={viewRef}
        />
      )}

      {showSkeleton && !ready && !hasError ? (
        <View style={styles.skeleton} pointerEvents="none">
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      ) : null}

      {/* Bottom gradient + caption */}
      {!cleanMode && !hasError ? (
        <View style={styles.captionWrap} pointerEvents="none">
          <Text style={styles.caption} numberOfLines={1}>
            {video.filename}
          </Text>
        </View>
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

      {!cleanMode && !hasError ? (
        <>
          <TopBar
            folderName={sourceLabel}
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
  captionWrap: {
    position: 'absolute',
    left: 0,
    right: 96,
    bottom: 96,
    paddingTop: 40,
    paddingHorizontal: spacing.lg,
  },
  caption: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    textShadowColor: 'rgba(0,0,0,0.9)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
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
  progressWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.xs,
  },
});
