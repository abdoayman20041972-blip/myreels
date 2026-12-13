import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Text,
  Animated,
  AppState,
  Platform,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  useVideoPlayer,
  VideoView,
  isPictureInPictureSupported,
  type VideoPlayer,
} from 'expo-video';
import { mayPlayAudio, isPipLive } from '@/domain/audioGate';
import { trackPlayer } from '@/services/playerRegistry';
import { takePendingSeek } from '@/services/seekBridge';
import * as KeepAwake from 'expo-keep-awake';
import { ZoomableVideo } from './ZoomableVideo';
import { toggleMute } from './toggleMute';
import { TopBar } from './TopBar';
import { SideActions } from './SideActions';
import { VideoInfo } from './VideoInfo';
import { ProgressBar } from './ProgressBar';
import { ErrorCard } from './ErrorCard';
import { playFailureText } from './playFailureText';
import { deleteVideosFromDevice } from '@/services/videoDelete';
import { useWatchTracker } from './useWatchTracker';
import { appendErrorLog, stripUriLike } from '@/ui/errorLog';
import { usePlayableUri } from './usePlayableUri';
import { describePlaybackFile } from '@/services/videoCrypto';
import { useFeedStoreInstance, useFeedStore } from '@/state/feedStore';
import { decideResizeMode } from '@/domain/aspectFit';
import { effectivePlaybackRate } from '@/domain/playbackRate';
import { bufferPolicyForDuration } from '@/domain/playbackBuffer';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { nextSpeed, playerBottomLift, railBottomAlignedToChip } from '@/domain/playerChrome';
import { likedAfterDoubleTap } from '@/domain/likeRules';
import { resumePositionMs } from '@/domain/resume';
import { retryPlayback } from '@/domain/retryPlayback';
import { isParkedAtEnd, shouldAutoAdvance, shouldResetAdvanceLatch } from '@/domain/autoAdvance';
import { shouldEnterPipOnBackground } from '@/domain/pip';
import { useLibraryStore } from '@/state/libraryStore';
import { useGestureOverlayStore } from '@/state/gestureOverlayStore';
import { useLockStore } from '@/state/lockStore';
import { useSettingsStore } from '@/state/settingsStore';
import { currentDialog } from '@/ui/appDialog';
import { useUiStore } from '@/state/uiStore';
import { shareVideoFile } from '@/services/share';
import { hapticLight } from '@/ui/haptics';
import { Icon } from '@/ui/Icon';
import { BottomScrim, TopScrim } from '@/ui/Scrim';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import {
  playerColors as colors,
  spacing,
  absoluteFill,
  feedLayout,
  fonts,
  fontSizes,
} from '@/ui/theme';
import { motionMs, motionSpring } from '@/ui/reduceMotion';

/**
 * One feed item. Player policy (plan 6.2): only the active item plays; the next
 * item is mounted with a paused player for instant start; items outside the
 * 3-item window unmount and release their player.
 */
/** The rail's bottom item: minHeight 48 (SideActions.action). */
const ACTION_ITEM_HEIGHT = 48;
const SKELETON_DELAY_MS = 400;
const KEEP_AWAKE_TAG = 'feed-active';
/** v4.1 — mid-playback stall indicator: sub-350ms buffering blips (common on
 * local files right after a seek) must not flash a spinner. */
const STALL_INDICATOR_DELAY_MS = 350;
/** 8.1.2 — how long the touch-lock hint stays up after the lock engages. */
const LOCK_HINT_MS = 2200;

/** Phase 5 — double-tap like burst: icon size and its centering offset. */
const HEART_ICON_SIZE = 84;
const HEART_OFFSET = -HEART_ICON_SIZE / 2;

type VideoItemProps = {
  videoId: string;
  isActive: boolean;
  itemHeight: number;
  sourceLabel: string | null;
  onSkip: () => void;
  /** v6.10.x (V-08) — `expected` rides along on unregister so the screen
   *  registry only drops THIS cell's player (a recycled cell may have
   *  already re-registered a new one under the same index). */
  registerPlayer: (
    index: number,
    player: VideoPlayer | null,
    expected?: VideoPlayer | null,
  ) => void;
  index: number;
};

/**
 * v4.0 — memo: when the pager flips the active index, only the items whose
 * `isActive` actually changed re-render; the far neighbor (same videoId,
 * same callbacks) skips a full player-surface reconciliation for free.
 * Store-driven updates still re-render normally — zustand hooks bypass
 * props equality.
 */
export const VideoItem = memo(function VideoItem({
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
  const autoScrollEnabled = useSettingsStore((s) => s.autoScrollEnabled);
  const pipEnabled = useSettingsStore((s) => s.pipEnabled);
  const showFolderChip = useSettingsStore((s) => s.showFolderChip);
  const showFilename = useSettingsStore((s) => s.showFilename);
  // 8.0.1 — the touch lock only LOCKS: the controls stay visible but dead
  // (scroll, gestures, buttons), except the hide button. It no longer hides them.
  const cleanMode = useUiStore((s) => s.cleanMode);
  const touchLocked = useUiStore((s) => s.touchLocked);
  // 8.1.2 — L2: `touchLockedHint` was never rendered anywhere, so nothing told
  // the user the dead-looking controls were locked on purpose. Shown briefly
  // when the lock engages.
  const [lockHint, setLockHint] = useState(false);
  // v2.1: nothing plays or sounds while the app lock overlay is up.
  const locked = useLockStore((s) => s.locked);
  // v6.10.x (V-03) — PiP may only arm while THIS screen is the focused one:
  // the home-tab feed stays mounted behind Folders/Settings, and Android 12+
  // auto-entered PiP for the paused background video on the way out.
  const screenFocused = useFeedStore((s) => s.screenFocused);
  const accent = useAccent();
  const window = useWindowDimensions();
  // v3.1 — audio isolation: read NON-reactively (getState) at effect-run
  // time. The activation effect below must not RE-RUN on focus changes (that
  // would autoplay on refocus); it only needs to REFUSE to start the player
  // when a re-run lands while another tab is on top.
  const feedStore = useFeedStoreInstance();

  const [isPlaying, setIsPlaying] = useState(false);
  const [hasError, setHasError] = useState(false);
  // v7.2.1 — why the PLAYER refused an (encrypted) video, for the error card.
  const [playerErrorDetail, setPlayerErrorDetail] = useState<string | undefined>(undefined);
  const [ready, setReady] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  // v4.1 — long-video support: a debounced mid-playback stall indicator,
  // separate from the initial-load skeleton (a 2h movie that hits an
  // unbuffered region shows "still working" feedback, not a dead freeze).
  const [stalled, setStalled] = useState(false);
  const [trackSize, setTrackSize] = useState<{ width: number; height: number } | null>(null);
  // v2.2 — bottom info block metrics (block + folder chip heights) used to
  // raise the side action rail so «المزيد» meets the folder-name row.
  const [infoBlockH, setInfoBlockH] = useState(0);
  const [infoChipH, setInfoChipH] = useState<number | null>(null);
  // v3.3 — "is a seek drag active" bit for the center play icon; flips only
  // on show/hide transitions, not on every preview update. (The seek gesture
  // itself lives in the feed-level PowerGestureLayer since v3.6.)
  const isSeeking = useGestureOverlayStore((s) => s.seek != null);
  const viewRef = useRef<VideoView | null>(null);
  // v4.1 — mirrors `ready` for the statusChange listener (its effect only
  // re-runs on [player], so a `ready` closure would go stale after the first
  // ready). Tells a mid-playback rebuffer apart from the initial load.
  const readyRef = useRef(false);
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

  const playable = usePlayableUri(video ?? null, isActive, locked);
  const playableUriRef = useRef<string | null>(null);
  useEffect(() => {
    playableUriRef.current = playable.uri;
  }, [playable.uri]);
  const player = useVideoPlayer(video && playable.uri ? { uri: playable.uri } : null, (p) => {
    // v6.0 — loop only when auto-scroll is OFF: with it ON the player
    // parks at the end and the timeUpdate listener advances the feed.
    p.loop = !useSettingsStore.getState().autoScrollEnabled;
    p.muted = useSettingsStore.getState().muted;
    p.preservesPitch = true;
    p.timeUpdateEventInterval = 0.5;
    // v6.10 — audio focus: claim EXCLUSIVE focus (doNotMix). expo-video's
    // native AudioFocusManager then pauses every unmuted player on
    // AUDIOFOCUS_LOSS / _LOSS_TRANSIENT (incoming call, another app
    // starting audio) and pauses instead of ducking on a CAN_DUCK loss —
    // our audio never mixes over, or under, anyone else's. Background
    // playback and the now-playing notification are explicitly OFF so a
    // future expo-video default change can't resurrect them.
    p.audioMixingMode = 'doNotMix';
    p.staysActiveInBackground = false;
    p.showNowPlayingNotification = false;
    // v4.1 — ADAPTIVE buffering (was one-size-fits-all v3.2 values): the
    // policy comes from the row's known duration_ms, so a long movie gets a
    // 90s forward cushion + 3s resume gate while reels keep the snappy 30s /
    // 1.5s profile. Re-asserted in the activation effect below.
    p.bufferOptions = bufferPolicyForDuration(video ? video.duration_ms : 0);
  });

  // A new (or missing) player is not playing yet: without this the center
  // play icon stayed hidden and keep-awake stayed on while an encrypted
  // video re-decrypted. Render-phase reset (set-state-in-effect is banned).
  const [statePlayer, setStatePlayer] = useState(player);
  if (statePlayer !== player) {
    setStatePlayer(player);
    setIsPlaying(false);
  }

  // v6.0 — auto-scroll latch: fires the skip ONCE per video end; a seek back
  // (or a new activation) re-arms it so a replay can advance again.
  const advanceFiredRef = useRef(false);
  const isActiveRef = useRef(isActive);
  useEffect(() => {
    isActiveRef.current = isActive;
    if (isActive) {
      advanceFiredRef.current = false;
    }
  }, [isActive]);
  // The timeUpdate listener's effect re-runs only on [player]; onSkip must
  // ride a ref so a stale closure never swallows an advance.
  const onSkipRef = useRef(onSkip);
  useEffect(() => {
    onSkipRef.current = onSkip;
  }, [onSkip]);

  // Register/unregister for sheet pause/resume control.
  useEffect(() => {
    // v7.0.0 — also tracked process-wide so the root layout's background
    // sweep can silence a player no FeedScreen map still knows about.
    const untrack = player
      ? trackPlayer(player, () => {
          // v7.0.1 — audible only on the active item of the focused, unlocked
          // screen with no sheet open, and only while the app is on screen
          // (or its own PiP window is up).
          // v7.0.4 — «its own PiP window is up» is now VERIFIED: a raw
          // pipActive flag could be a phantom (the manual pre-Android-12
          // entry armed it optimistically, the window never came, the promise
          // never rejected) and stood the watchdog down forever — the
          // «audio keeps playing after I leave the app» bug. An unconfirmed
          // arm only counts while it is still young (entry in flight); see
          // domain/audioGate.isPipLive.
          const appOnScreen =
            AppState.currentState === 'active' || isPipLive(Date.now(), useUiStore.getState());
          return (
            appOnScreen &&
            mayPlayAudio({
              isActiveItem: isActiveRef.current,
              screenFocused: feedStore.getState().screenFocused,
              locked: useLockStore.getState().locked,
              sheetOpen: useUiStore.getState().activeSheet === 'comments',
            })
          );
        })
      : null;
    if (player) {
      registerPlayer(index, player);
    }
    // v6.10.x (V-08) — identity-guarded unregister: a recycled cell can
    // register its NEW player under this index before the outgoing cell's
    // cleanup runs; deleting unconditionally then killed the live player.
    return () => {
      untrack?.();
      registerPlayer(index, null, player);
    };
  }, [player, index, registerPlayer, feedStore]);

  // v6.2 — PiP on Android 8–11 («ميزة pip لا تعمل لاني اندرويد ١١»):
  // expo-video's startsPictureInPictureAutomatically maps to
  // setAutoEnterEnabled — Android 12+ ONLY. Below that the system never
  // auto-enters, so the app itself calls startPictureInPicture() the moment
  // it backgrounds while THIS item is the active, playing one. On 12+ the
  // native auto-enter owns the transition (the manual call is skipped, it
  // would double-fire).
  //
  // v6.10 — the manual call now flags the window in the ui store BEFORE the
  // async native call: FeedScreen's background listener (registered in
  // unpredictable order relative to this one — listener order follows mount
  // order) must see the imminent PiP and keep its hands off the player, or
  // the two listeners would race and the PiP candidate would end up paused.
  const playerRef = useRef(player);
  useEffect(() => {
    playerRef.current = player;
  }, [player]);
  useEffect(() => {
    if (Platform.OS !== 'android') {
      return undefined;
    }
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'background') {
        return;
      }
      const p = playerRef.current;
      if (
        !shouldEnterPipOnBackground(
          // On Android Platform.Version is the SDK int (the string case is
          // web-only; this listener never mounts there).
          Number(Platform.Version),
          isActiveRef.current,
          useSettingsStore.getState().pipEnabled,
          p?.playing ?? false,
          isPictureInPictureSupported(),
        )
      ) {
        return;
      }
      useUiStore.getState().setPipActive(true); // v7.0.4 — OPTIMISTIC, unconfirmed: expires if no window confirms it
      viewRef.current?.startPictureInPicture().catch(() => {
        /* entering PiP is best-effort — never crash on the way out */
        // v6.10 — retract the optimistic flag and silence this item: the
        // app is already backgrounded, and FeedScreen's background listener
        // kept its hands off because of the flag being retracted here. The
        // confirm-timeout sweep in FeedScreen catches the rest.
        useUiStore.getState().setPipActive(false);
        playerRef.current?.pause();
      });
    });
    return () => sub.remove();
  }, []);

  // Player event wiring (refs, no stale closures).
  useEffect(() => {
    if (!player) {
      return;
    }
    const statusSub = player.addListener('statusChange', ({ status, error }) => {
      if (status === 'readyToPlay') {
        setReady(true);
        readyRef.current = true;
        setHasError(false);
        setStalled(false);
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
          // Prompt 4 — "open at 0:14" from the notes screen wins over resume.
          const noteSeekMs = v ? takePendingSeek(v.id) : null;
          if (noteSeekMs != null) {
            player.currentTime = noteSeekMs / 1000;
          } else if (v) {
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
      } else if (status === 'loading') {
        // v4.1 — expo-video 58 has no 'buffering' status: a mid-playback
        // rebuffer re-enters 'loading' (media3 STATE_BUFFERING → LOADING).
        // Only a stall AFTER the first readyToPlay shows the pill — the
        // initial load is covered by the skeleton.
        if (readyRef.current) {
          setStalled(true);
        }
      } else if (status === 'error') {
        appendErrorLog({
          message: `[player] error: ${stripUriLike(error?.message ?? 'unknown')}`,
          at: Date.now(),
        });
        setHasError(true);
        if (videoRef.current?.is_encrypted === 1) {
          setPlayerErrorDetail(
            `player: ${error?.message ?? 'unknown'} · ${describePlaybackFile(playableUriRef.current)}`,
          );
        }
        setIsPlaying(false);
        setStalled(false);
      } else if (status === 'idle') {
        setStalled(false);
      }
    });
    const playingSub = player.addListener('playingChange', ({ isPlaying: playing }) => {
      // v7.0.0 — THE AUDIO GATE. Whatever started this player (a late play(),
      // a source swap, a retry, a recycled cell), it may only be audible when
      // this is the active item on the focused screen, unlocked, with no
      // sheet open. Otherwise cut it off right here, at the one point every
      // start path shares.
      if (
        playing &&
        !mayPlayAudio({
          isActiveItem: isActiveRef.current,
          screenFocused: feedStore.getState().screenFocused,
          locked: useLockStore.getState().locked,
          sheetOpen: useUiStore.getState().activeSheet === 'comments',
        })
      ) {
        player.pause();
        return;
      }
      setIsPlaying(playing);
    });
    // v6.0 — auto-scroll end detection: the player's last timeUpdate before
    // parking at the end can land ~0.5s short, so the domain tolerance covers
    // a full interval. The latch guarantees exactly one skip per video end.
    const timeSub = player.addListener('timeUpdate', ({ currentTime }) => {
      const duration = Number.isFinite(player.duration) ? player.duration : 0;
      if (shouldResetAdvanceLatch(currentTime, duration)) {
        advanceFiredRef.current = false;
      }
      // v6.10.x (V-08) — recycled cell: a stale end-of-playback tick from the
      // OLD source must not skip the NEW video. readyRef stays false until
      // the replacement source fires its own readyToPlay.
      if (!readyRef.current) {
        return;
      }
      const endReached = shouldAutoAdvance(
        useSettingsStore.getState().autoScrollEnabled,
        isActiveRef.current,
        advanceFiredRef.current,
        currentTime,
        duration,
      );
      if (endReached) {
        // 8.0.0 — a sheet (menu, notes, speed) or an in-app dialog is open:
        // the video stays parked at its end. The latch is CLOSED, so closing
        // the sheet does not make a stray tick skip the feed; a replay (a
        // backward seek) re-arms it as usual.
        const blocked = useUiStore.getState().activeSheet !== null || currentDialog() !== null;
        advanceFiredRef.current = true;
        if (!blocked) {
          onSkipRef.current();
        }
      }
    });
    return () => {
      statusSub.remove();
      playingSub.remove();
      timeSub.remove();
    };
  }, [player, feedStore]);

  // Keep the resume listener's view of the row fresh, and re-arm the
  // once-per-video latch when the underlying video changes.
  useEffect(() => {
    videoRef.current = video;
  }, [video]);

  // Reset per-video visual state when the underlying video changes.
  useEffect(() => {
    setHasError(false);
    setReady(false);
    readyRef.current = false;
    setStalled(false);
    setTrackSize(null);
    resumedRef.current = false;
    advanceFiredRef.current = false; // v6.0 — a fresh video can auto-advance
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
    () =>
      video
        ? effectivePlaybackRate(video.playback_rate, video.playback_rate_custom, defaultSpeed)
        : 1,
    [video, defaultSpeed],
  );
  useEffect(() => {
    if (!player || !video) {
      return;
    }
    if (isActive && !locked && feedStore.getState().screenFocused) {
      // Re-apply the creation props too: a source replace (app-only toggle)
      // must not leave a stale loop/pitch/update-interval/buffer policy
      // behind. v4.1: the buffer policy follows the (possibly changed) row.
      // v6.0: the loop flag follows the live auto-scroll setting.
      // v6.10: the audio-focus policy is re-asserted too (doNotMix + no
      // background playback + no now-playing notification).
      player.loop = !useSettingsStore.getState().autoScrollEnabled;
      player.preservesPitch = true;
      player.timeUpdateEventInterval = 0.5;
      player.audioMixingMode = 'doNotMix';
      player.staysActiveInBackground = false;
      player.showNowPlayingNotification = false;
      player.bufferOptions = bufferPolicyForDuration(video.duration_ms);
      player.playbackRate = effectiveRate;
      player.muted = useSettingsStore.getState().muted;
      // Revisiting a video that already auto-advanced: it is parked at its
      // end. Rewind it and keep the latch closed until playback moves away
      // from the end, so a stale end tick cannot skip again (scroll-back loop).
      if (
        useSettingsStore.getState().autoScrollEnabled &&
        isParkedAtEnd(player.currentTime, player.duration)
      ) {
        advanceFiredRef.current = true;
        player.currentTime = 0;
      }
      void player.play();
    } else {
      player.pause();
    }
    // effectiveRate is deliberately NOT a dependency: a speed tap re-ran this
    // effect and its play() call resumed a video the user had paused. The
    // live-rate effect below applies speed changes without touching playback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, locked, player, videoId, video?.uri]);

  // Live updates: speed (per video or global default) + global mute (plan 5.8/5.9).
  // v6.0 — live loop updates: flipping auto-scroll mid-playback takes effect
  // immediately (no need to leave and re-enter the feed).
  useEffect(() => {
    if (player) {
      player.loop = !autoScrollEnabled;
    }
  }, [player, autoScrollEnabled]);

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
    // 8.0.0 — screenFocused: a feed refocus (tab switch and back) re-applies
    // the setting too, so a swipe mute can never survive on the active item.
  }, [player, isActive, muted, video?.uri, screenFocused]);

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

  // The navigation bar is FIXED: it no longer auto-hides during playback.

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

  // v4.1 — debounced stall indicator: sub-350ms buffering blips (common
  // right after a seek on local files) never flash; the pill appears only
  // when a stall OUTLIVES the blip window, and hides the moment buffering
  // ends. Gated to the ACTIVE item — neighbors preload silently.
  const [showStall, setShowStall] = useState(false);
  useEffect(() => {
    if (!stalled) {
      setShowStall(false);
      return;
    }
    const timer = setTimeout(() => setShowStall(true), STALL_INDICATOR_DELAY_MS);
    return () => clearTimeout(timer);
  }, [stalled]);

  // Center play icon fades in on pause, out on play. Hidden while seeking —
  // the drag pauses the player, and a play button under the time bubble
  // would read as "tap to resume the scrub" (Phase 6).
  useEffect(() => {
    Animated.timing(centerOpacity, {
      toValue: isActive && !isPlaying && !hasError && !isSeeking ? 1 : 0,
      duration: motionMs(150),
      useNativeDriver: true,
    }).start();
  }, [isActive, isPlaying, hasError, isSeeking, centerOpacity]);

  // Phase 6 — leaving the active slot mid-gesture does not always deliver
  // the gesture's terminal callback (the gesture tree is rebuilt when the
  // handlers are swapped for null). Clear the indicators here; the playback
  // rate self-heals because the activation effect re-applies effectiveRate.
  useEffect(() => {
    if (!isActive) {
      useGestureOverlayStore.getState().setSeek(null);
      // v3.4 — a hold or edge drag that never delivered its terminal
      // callback must not leave the feed scroll frozen either.
      // v3.5 FIX: use the BODY-level store instance (line above, captured in
      // `feedStore`). Calling useFeedStoreInstance() HERE would invoke
      // useContext inside an effect — an Invalid hook call that crashed the
      // whole feed on Android the moment a second item mounted.
      feedStore.getState().setScrollEnabled(true);
    }
  }, [isActive, feedStore]);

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

  // v6.10 — PiP window lifecycle → the ui store. expo-video broadcasts both
  // events to EVERY mounted VideoView (not just the floating one), so these
  // fire per item; the flag is idempotent and there is exactly one system
  // PiP window, which is exactly why a global memory-only flag is the right
  // home for it. FeedScreen subscribes and runs the stop/resume policy.
  const handlePipStart = useCallback(() => {
    // v7.0.4 — CONFIRMED: the native window is genuinely up. Only this
    // confirmation keeps the flag trusted past PIP_UNCONFIRMED_EXPIRY_MS.
    useUiStore.getState().setPipActive(true, true);
  }, []);
  const handlePipStop = useCallback(() => {
    useUiStore.getState().setPipActive(false);
  }, []);

  const contentFit = useMemo(() => {
    if (!video) {
      return 'cover' as const;
    }
    const width = trackSize?.width ?? video.width ?? 0;
    const height = trackSize?.height ?? video.height ?? 0;
    if (width <= 0 || height <= 0) {
      return 'cover' as const;
    }
    return decideResizeMode(
      width,
      height,
      window.width,
      itemHeight > 0 ? itemHeight : window.height,
    );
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
  // The docked nav bar overlays the bottom: everything rises above it.
  const insetsBottom = useSafeAreaInsets().bottom;
  const progressLift = playerBottomLift(insetsBottom) + 2; // time row + progress bar: original position
  const navLift = progressLift + 12; // folder chip and side rail ride 12dp higher, aligned together
  const actionsBottom = useMemo(() => {
    // v2.3.2 — the info block sits right above the progress bar now, so the
    // rail's baseline tracks the block's own bottom edge (infoBottomInset).
    // v6.10.x (V-10) — the app-only badge counts as info-block content too:
    // it renders even with both name toggles off.
    const base = feedLayout.infoBottomInset + navLift;
    const infoVisible = showFolderChip || showFilename || video?.is_private === 1;
    if (cleanMode || hasError || !infoVisible) {
      return base;
    }
    if (showFolderChip && sourceLabel != null && infoChipH != null && infoBlockH > 0) {
      // Centre the rail's last circle (48dp item, 44dp circle) on the chip's
      // centre so the ⋮ button and the chips share one horizontal line.
      return railBottomAlignedToChip(base, infoBlockH, infoChipH, ACTION_ITEM_HEIGHT);
    }
    return base;
  }, [
    cleanMode,
    hasError,
    showFolderChip,
    showFilename,
    video,
    sourceLabel,
    infoChipH,
    infoBlockH,
    navLift,
  ]);

  const handleShare = useCallback(() => {
    if (!video) {
      return;
    }
    const ui = useUiStore.getState();
    ui.setShareBusy(true);
    // v6.8.1 — shareAsync resolves the moment the SYSTEM sheet OPENS, so
    // 'ok' says nothing about an actual share (and a cancel also resolves
    // fine): no success toast, no success haptic — both would be lies.
    // Only a real failure talks; a silent cancel stays silent.
    void shareVideoFile(video, { dialogTitle: strings.share }).then((outcome) => {
      ui.setShareBusy(false);
      if (outcome === 'error') {
        ui.showToast(strings.shareFailedToast);
      } else if (outcome === 'no-space') {
        ui.showToast(strings.shareNoSpaceToast);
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
          motionSpring(heartScale, 1.15, 5),
          Animated.timing(heartOpacity, {
            toValue: 1,
            duration: motionMs(90),
            useNativeDriver: true,
          }),
        ]),
        Animated.timing(heartScale, { toValue: 1, duration: motionMs(90), useNativeDriver: true }),
        Animated.delay(340),
        Animated.timing(heartOpacity, {
          toValue: 0,
          duration: motionMs(240),
          useNativeDriver: true,
        }),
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

  useEffect(() => {
    if (!touchLocked) {
      setLockHint(false);
      return undefined;
    }
    setLockHint(true);
    const t = setTimeout(() => setLockHint(false), LOCK_HINT_MS);
    return () => clearTimeout(t);
  }, [touchLocked]);

  // v3.6 — hold-to-boost, the horizontal seek and the edge brightness/
  // volume drags live in the feed-level PowerGestureLayer now (they drive
  // the ACTIVE player through the screen's registry); the "2x" pill and
  // the seek bubble render there too, once per feed instead of per item.

  if (!video) {
    return <View style={{ height: itemHeight, backgroundColor: colors.background }} />;
  }

  return (
    <View style={[styles.item, { height: itemHeight }]}>
      {hasError || playable.phase === 'error' ? (
        <View style={absoluteFill} pointerEvents={touchLocked ? 'none' : 'box-none'}>
        <ErrorCard
          lost={playable.phase === 'error' && playable.lost === true}
          detail={
            playable.phase === 'error'
              ? [playFailureText(playable.failure), playable.detail].filter(Boolean).join('\n')
              : playerErrorDetail
          }
          onRemove={() => {
            // 8.1.2 — L9: every other delete path (FeedScreen's sheet) also
            // drops the id from the queue. Without it the queue kept a dead
            // entry, which rendered as a blank page.
            void deleteVideosFromDevice([videoId]).then((outcome) => {
              if (outcome === 'ok') {
                feedStore.getState().removeFromQueue(videoId);
              }
              onSkip();
            });
          }}
          onSkip={onSkip}
          onRetry={() => {
            setHasError(false);
            setPlayerErrorDetail(undefined);
            if (playable.phase === 'error') {
              // The DECRYPT failed: re-demand it (the window resets the error
              // entry and runs it again). Feeding the encrypted uri to the
              // player here would just error a second time.
              playable.retry();
              return;
            }
            retryPlayback(player, playable.uri ?? video.uri);
          }}
        />
        </View>
      ) : (
        <ZoomableVideo
          player={player}
          contentFit={contentFit}
          onSingleTap={togglePlayPause}
          onDoubleTap={isActive ? handleDoubleTap : null}
          videoKey={videoId}
          locked={touchLocked}
          viewRef={viewRef}
          allowsPiP={pipEnabled && isActive && screenFocused && !locked}
          onPictureInPictureStart={handlePipStart}
          onPictureInPictureStop={handlePipStop}
        />
      )}

      {playable.phase === 'decrypting' ? (
        <View style={styles.skeleton} pointerEvents="none">
          <ActivityIndicator color={colors.text} />
          <Text style={{ color: colors.text, marginTop: 8 }}>
            {strings.decryptingVideo} {Math.round(playable.progress * 100)}%
          </Text>
        </View>
      ) : null}

      {showSkeleton && !ready && !hasError ? (
        <View style={styles.skeleton} pointerEvents="none">
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      ) : null}

      {/* v4.1 — mid-playback stall pill (long videos): a compact spinner in
          the center while the player refills its buffer, so an unbuffered
          seek region reads as "working", not as a frozen frame. */}
      {showStall && isActive && !hasError && ready ? (
        <View style={styles.skeleton} pointerEvents="none">
          <View style={styles.stallPill}>
            <ActivityIndicator size="small" color={colors.text} />
          </View>
        </View>
      ) : null}

      {/* v2.1 — bottom scrim + info block (folder chip above the video name).
          Replaces the old bare filename caption.
          v6.10.x (V-10) — the scrim rides along with the info block: hiding
          both name toggles used to leave a bare gradient over nothing (the
          app-only badge alone does not justify it). */}
      {!cleanMode && !hasError && (showFolderChip || showFilename || video.is_private === 1) ? (
        <>
          <BottomScrim />
          <VideoInfo
            folderName={sourceLabel}
            filename={video.custom_name ?? video.filename}
            showFolderChip={showFolderChip}
            showFilename={showFilename}
            appOnly={video.is_private === 1}
            encrypted={video.is_encrypted === 1}
            onBlockHeight={setInfoBlockH}
            onChipHeight={setInfoChipH}
            bottomLift={navLift}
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

      {/* v3.6 — the seek bubble and the "2x" hold pill render in the
          feed-level PowerGestureLayer now, once per feed. */}

      {!cleanMode && !hasError ? (
        <>
          {/* v6.7 — top scrim: keeps the mute/speed chips readable on bright
              skies; sits UNDER the TopBar like BottomScrim sits under the
              info block. */}
          <TopScrim />
          <TopBar
            locked={touchLocked}
            muted={muted}
            onMutePress={() => {
              const st = useSettingsStore.getState();
              toggleMute(player, isActive, () => st.muted, st.setMuted);
            }}
          />
          {isActive ? (
            <>
              <SideActions
                locked={touchLocked}
                liked={video.liked === 1}
                commentCount={commentCount}
                bottomOffset={actionsBottom}
                onLike={() => void useLibraryStore.getState().toggleLike(videoId)}
                onComments={() => useUiStore.getState().openSheet('comments', videoId)}
                onShare={handleShare}
                onCleanMode={() => useUiStore.getState().toggleCleanMode()}
                speed={effectiveRate}
                onSpeed={() =>
                  void useLibraryStore.getState().setPlaybackRate(videoId, nextSpeed(effectiveRate))
                }
                onMore={() => useUiStore.getState().openSheet('more', videoId)}
                onFullscreen={
                  isLandscapeVideo ? () => void viewRef.current?.enterFullscreen() : null
                }
              />
              <View
                style={[styles.progressWrap, { bottom: progressLift }]}
                pointerEvents={touchLocked ? 'none' : 'box-none'}
              >
                <ProgressBar player={player} fallbackDurationMs={video.duration_ms} />
              </View>
            </>
          ) : null}
        </>
      ) : null}

      {lockHint ? (
        <View style={styles.lockHint} pointerEvents="none">
          <Text style={styles.lockHintText}>{strings.touchLockedHint}</Text>
        </View>
      ) : null}
    </View>
  );
});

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
  stallPill: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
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
  lockHint: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: '42%',
    alignItems: 'center',
  },
  lockHintText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    overflow: 'hidden',
  },
  progressWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.md,
    // v6.8 — 8 → 14: a deliberate safety margin between the draggable bar
    // and the docked tab bar's top edge, so a thumb aiming at the bar's
    // bottom end can't slip onto a tab (the user-specified 12–16dp band).
    paddingBottom: 14,
  },
});
