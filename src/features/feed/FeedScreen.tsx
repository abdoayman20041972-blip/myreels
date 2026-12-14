import { appAlert } from '@/ui/appDialog';
import { useDecoyStore } from '@/state/decoyStore';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, View } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { isPictureInPictureSupported, type VideoPlayer } from 'expo-video';
import { FeedList } from './FeedList';
import type { PlayerRegistry } from './types';
import { SpeedSheet } from './SpeedSheet';
import { CommentsSheet } from './CommentsSheet';
import { notePositionFromSeconds } from '@/domain/timedNotes';
import { MoreSheet } from './MoreSheet';
import { AddToFolderSheet } from '@/features/folders/AddToFolderSheet';
import {
  createFeedStore,
  FeedStoreContext,
  useFeedStore,
  type FeedScope,
  type FeedStore,
} from '@/state/feedStore';
import { useLibraryStore } from '@/state/libraryStore';
import { useLockStore } from '@/state/lockStore';
import { useSettingsStore } from '@/state/settingsStore';
import { takePendingFeedQueue } from '@/state/pendingQueue';
import { useUiStore } from '@/state/uiStore';
import { deleteVideosFromDevice } from '@/services/videoDelete';
import { guardBulkFailure } from '@/features/folders/bulkGuard';
import { syncLibrary } from '@/services/mediaSync';
import { effectivePlaybackRate } from '@/domain/playbackRate';
import {
  decideOnAppStateChange,
  decideOnPipStop,
  isPipCandidateOnBackground,
  PIP_CONFIRM_TIMEOUT_MS,
  PIP_EXPAND_GRACE_MS,
} from '@/domain/pip';
import { shouldResumePlayback } from '@/domain/resumeAudio';
import { isLibraryVisible } from '@/domain/visibility';
import { folderDisplayName } from '@/domain/folderOverrides';
import { useFolderOverridesStore } from '@/state/folderOverridesStore';
import { removePlayerIfCurrent } from '@/domain/playerRegistry';
import { strings } from '@/ui/strings.ar';
import { TouchLock } from './TouchLock';
import { Icon } from '@/ui/Icon';
import { absoluteFill, playerColors as colors } from '@/ui/theme';
import { useBottomInset } from '@/ui/useBottomInset';

/**
 * Shared feed screen used by the home tab and the scoped /feed/[scope] route.
 * FeedScreen itself only creates the per-instance feed store and provides it
 * via context; ALL consumers (useFeedStore/useFeedStoreInstance) must live in
 * FeedScreenInner or deeper — a React context provider rendered by a
 * component applies to its children, never to the component itself.
 * FeedScreenInner owns: the screen-local player registry, sheets, share
 * overlay, sheet-open and focus/blur pause/resume of the active player.
 *
 * v2.1: the immersive navigation-bar hiding was REMOVED (it changed the
 * bottom safe-area inset and made the tab bar jump); the tab bar now has a
 * fixed inset-aware height instead (see (tabs)/_layout.tsx).
 *
 * The home-tab feed stays mounted while other screens are shown on top, so it
 * must pause when it loses focus (tab switch or a pushed route) and resume only
 * if it was playing — otherwise two players could be audible at once (plan 6.2:
 * only the active item plays).
 */
type FeedScreenProps = {
  scope: FeedScope;
  folderId?: string | null;
  startVideoId?: string | null;
  canGoBack?: boolean;
};

/** The player stays dark, so while the feed is the focused screen the status
 * bar icons are light; every other screen (light identity) keeps dark icons
 * from the root. */
function FocusedLightStatusBar(): React.JSX.Element | null {
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  return focused ? <StatusBar style="light" /> : null;
}

export function FeedScreen(props: FeedScreenProps): React.JSX.Element {
  // Per-screen feed store (queue frozen for THIS screen's session). Rendering
  // the provider HERE and consuming it in FeedScreenInner (a child) is what
  // makes the context visible to every useFeedStore call below the provider.
  const storeRef = useRef<FeedStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = createFeedStore();
  }
  const store = storeRef.current;

  return (
    <FeedStoreContext.Provider value={store}>
      <FeedScreenInner {...props} store={store} />
    </FeedStoreContext.Provider>
  );
}

type FeedScreenInnerProps = FeedScreenProps & {
  store: FeedStore;
};

function FeedScreenInner({
  scope,
  folderId = null,
  startVideoId = null,
  canGoBack = false,
  store,
}: FeedScreenInnerProps): React.JSX.Element {
  const router = useRouter();
  const hydrated = useLibraryStore((s) => s.hydrated);
  const shareBusy = useUiStore((s) => s.shareBusy);
  const cleanMode = useUiStore((s) => s.cleanMode);
  const bottomInset = useBottomInset();
  const activeSheet = useUiStore((s) => s.activeSheet);
  const sheetVideoId = useUiStore((s) => s.sheetVideoId);
  // v6.5 — «إضافة إلى مجلد» overlay state (captures the video id at open
  // time so closing the more sheet never clears it underneath).
  const [addToFolderFor, setAddToFolderFor] = useState<string | null>(null);
  const hideWatched = useSettingsStore((s) => s.hideWatched);
  const defaultSpeed = useSettingsStore((s) => s.defaultSpeed);
  const wasPlayingBeforeSheetRef = useRef(false);
  const wasPlayingBeforeBlurRef = useRef(false);

  const playersRef = useRef<PlayerRegistry>(new Map());
  const focusedRef = useRef(false);
  const wasPlayingBeforeBackgroundRef = useRef(false);
  // v6.10 — PiP stop bookkeeping: when the window went away, and whether the
  // active player was playing at that moment. The expand-grace resume reads
  // it; a dismissal (X) consumes it silently on the next 'active'.
  const pipStopRef = useRef<{ at: number; wasPlaying: boolean } | null>(null);
  // The predicted-PiP sweep timer, tracked so unmounting the screen cancels
  // it (an unmount used to leave it firing into a dead registry).
  const pipConfirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const registerPlayer = useCallback(
    (index: number, player: VideoPlayer | null, expected?: VideoPlayer | null) => {
      if (player) {
        playersRef.current.set(index, player);
      } else {
        // v6.10.x (V-08) — identity-guarded unregister: a recycled cell may
        // have re-registered a NEW player under this index before the
        // outgoing cell's cleanup ran; deleting unconditionally killed the
        // live player (dead seek/boost gestures, unstoppable audio).
        removePlayerIfCurrent(playersRef.current, index, expected);
      }
    },
    [],
  );

  // v6.10 — pause EVERY registered player (the active one AND the mounted
  // neighbors). Backgrounding used to pause only the active player; a
  // neighbor left playing by some race could keep the audio alive behind the
  // lock screen. Neighbors are also paused by their own activation effect,
  // so this sweep is the belt to that suspenders.
  const pauseAllRegistered = useCallback(() => {
    for (const p of playersRef.current.values()) {
      p.pause();
    }
  }, []);

  const activeIndex = useFeedStore((s) => s.activeIndex);
  // «إخفاء الواجهة» stays on across reels until tapped again (the eye
  // button restores it); only leaving the feed resets it (below).
  useEffect(
    () => () => {
      useUiStore.getState().setCleanMode(false);
    },
    [],
  );
  // v5.7 — the home-tab feed stays MOUNTED while a scoped feed is pushed on
  // top; both used to render the globally-driven sheets (duplicate DB reads,
  // duplicate BackHandlers) and both gesture layers tracked the same seek.
  // Only the FOCUSED screen owns the chrome now.
  const screenFocused = useFeedStore((s) => s.screenFocused);

  // Open (freeze) the queue once per mount. v6.3 — a launcher screen may
  // have staged an EXPLICITLY ORDERED queue (search results / folder grid
  // snapshot); consuming it is one-shot, so a remount after state restore
  // cleanly falls back to the scope-based queue.
  // v6.5.1 — WAIT for the library hydrate first: with the two-phase boot
  // (v6.5.1) the feed can mount while Phase B is still loading the library,
  // and openFeed snapshots the videos map at CALL time — an early call
  // would freeze an EMPTY queue that never refills.
  useEffect(() => {
    if (!hydrated) {
      return undefined;
    }
    store.getState().openFeed({
      scope,
      folderId,
      startVideoId,
      orderedIds: takePendingFeedQueue()?.ids ?? null,
    });
    const players = playersRef.current;
    return () => {
      store.getState().reset();
      players.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  // Pause when this screen loses focus (tab switch / route pushed on top);
  // resume only if it was playing before. Keep-awake follows playback state.
  // focusedRef feeds the background/resume policy below (v2.3.2).
  // v3.1: the focus state is ALSO published to the per-screen store so every
  // VideoItem can refuse to (re)start its player while another tab is on top
  // (audio isolation — changing the default speed from Settings used to
  // restart hidden reels audio).
  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      store.getState().setScreenFocused(true);
      const store2 = store;
      if (wasPlayingBeforeBlurRef.current) {
        wasPlayingBeforeBlurRef.current = false;
        const player = playersRef.current.get(store2.getState().activeIndex);
        // v7.0.0 — resume only when the app is really on screen and not
        // locked: a refocus that lands while hidden or behind the lock
        // overlay used to start the sound there.
        if (player && AppState.currentState === 'active' && !useLockStore.getState().locked) {
          void player.play();
        }
      }
      return () => {
        focusedRef.current = false;
        store.getState().setScreenFocused(false);
        useUiStore.getState().setCleanMode(false);
        const player = playersRef.current.get(store2.getState().activeIndex);
        wasPlayingBeforeBlurRef.current = player?.playing ?? false;
        // v7.0.0 — silence EVERY mounted player of this screen, not only the
        // active one: a neighbor left playing by a race kept sounding behind
        // the other tab.
        pauseAllRegistered();
      };
    }, [store, pauseAllRegistered]),
  );

  // v2.3.2 — background/foreground playback policy, moved here from VideoItem
  // so the SCREEN FOCUS decides. v6.10 rewired it onto the pure decision in
  // domain/pip.ts (decideOnAppStateChange) with three behavior changes:
  // - Leaving the app pauses EVERY registered player, not just the active
  //   one (no stray audio from a neighbor the pager kept mounted).
  // - Leaving the app while a PiP window is up — or the active item is ABOUT
  //   to enter one — keeps hands off: the window owns playback. The store
  //   flag covers the confirmed window; the isPipCandidateOnBackground
  //   prediction covers the race where the 'background' event beats
  //   onPictureInPictureStart to JS (listener order follows mount order, so
  //   the two listeners can land in either order). A PREDICTED entry that
  //   never confirms (screen-off instead of a home swipe, a refused entry)
  //   is swept silent after PIP_CONFIRM_TIMEOUT_MS.
  // - Returning: if the PiP window just stopped (expand race — the stop
  //   callback usually runs right before the matching 'active' event),
  //   playback continues when it was playing when the window closed and
  //   this screen is still the focused, unlocked one. Otherwise the v2.3.2
  //   rules apply: resume only when focused, was playing, not locked.
  // v3.1 — the session mute state is NO LONGER touched here: whatever the
  // user chose (muted / unmuted) survives every background stint and only a
  // full app kill resets it.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const player = playersRef.current.get(store.getState().activeIndex);
      const playing = player?.playing ?? false;
      const pipActive =
        useUiStore.getState().pipActive ||
        (!useLockStore.getState().locked &&
          isPipCandidateOnBackground(
            // The prediction is about THIS screen's active item — the only
            // one ZoomableVideo arms with allowsPiP.
            true,
            useSettingsStore.getState().pipEnabled,
            playing,
            isPictureInPictureSupported(),
          ));
      const decision = decideOnAppStateChange({ state, pipActive, playing });
      switch (decision.action) {
        case 'keep-pip-playing': {
          // Remember the playing state for a possible no-PiP return; a
          // dismissal (X) zeroes it in the PiP-stop subscription below.
          wasPlayingBeforeBackgroundRef.current = decision.wasPlaying;
          if (!useUiStore.getState().pipActive) {
            // PREDICTION, not confirmation: if no PiP window materializes
            // (screen-off, refused entry) silence everything after the
            // confirm window. Self-guarding — no bookkeeping on the other
            // paths: a returned-to-foreground app or a since-confirmed
            // window makes the callback a no-op.
            if (pipConfirmTimerRef.current != null) {
              clearTimeout(pipConfirmTimerRef.current);
            }
            pipConfirmTimerRef.current = setTimeout(() => {
              pipConfirmTimerRef.current = null;
              if (AppState.currentState !== 'active' && !useUiStore.getState().pipActive) {
                wasPlayingBeforeBackgroundRef.current = false;
                pauseAllRegistered();
              }
            }, PIP_CONFIRM_TIMEOUT_MS);
          }
          break;
        }
        case 'stop-all-players': {
          wasPlayingBeforeBackgroundRef.current = decision.wasPlaying;
          pauseAllRegistered();
          break;
        }
        case 'apply-resume-policy': {
          const stop = pipStopRef.current;
          if (stop) {
            pipStopRef.current = null;
            if (
              Date.now() - stop.at <= PIP_EXPAND_GRACE_MS &&
              shouldResumePlayback(
                stop.wasPlaying,
                focusedRef.current,
                useLockStore.getState().locked,
              )
            ) {
              // The expand race completed: the PiP window became the
              // fullscreen app again — keep playing where it left off.
              wasPlayingBeforeBackgroundRef.current = false;
              if (player) {
                player.muted = useSettingsStore.getState().muted;
                void player.play();
              }
              break;
            }
          }
          if (
            shouldResumePlayback(
              wasPlayingBeforeBackgroundRef.current,
              focusedRef.current,
              useLockStore.getState().locked,
            )
          ) {
            wasPlayingBeforeBackgroundRef.current = false;
            if (player) {
              // Apply the session mute state before the first frame of audio —
              // v3.1: it never changes while backgrounded, but reading it here
              // keeps the player honest after long stints.
              player.muted = useSettingsStore.getState().muted;
              void player.play();
            }
          } else {
            wasPlayingBeforeBackgroundRef.current = false;
            pauseAllRegistered();
          }
          break;
        }
      }
    });
    return () => {
      sub.remove();
      if (pipConfirmTimerRef.current != null) {
        clearTimeout(pipConfirmTimerRef.current);
        pipConfirmTimerRef.current = null;
      }
    };
  }, [store, pauseAllRegistered]);

  // v6.10 — PiP window lifecycle: the deep VideoView reports start/stop into
  // the ui store (mirrored by VideoItem); this subscription applies the
  // screen policy. The dismissal case is the long-standing PiP bug (since
  // v6.1): closing the PiP window with X while the app is hidden delivers
  // onPictureInPictureStop but NO further AppState event — without this hook
  // the player kept the audio alive over the home screen forever.
  useEffect(() => {
    const unsub = useUiStore.subscribe((state, prev) => {
      if (!prev.pipActive || state.pipActive) {
        return;
      }
      const player = playersRef.current.get(store.getState().activeIndex);
      pipStopRef.current = { at: Date.now(), wasPlaying: player?.playing ?? false };
      if (decideOnPipStop(AppState.currentState) === 'stop-all-players') {
        // Dismissed with X while hidden: silence everything NOW and forbid
        // the resume-on-return (the app is not on screen — nothing may keep
        // playing, and reopening later must show a paused feed).
        wasPlayingBeforeBackgroundRef.current = false;
        pauseAllRegistered();
      }
      // 'keep-playing': the window was EXPANDED back to fullscreen. Either
      // the stop event landed after the app was already active (nothing to
      // do — playback never stopped), or it landed just before the 'active'
      // event and the expand-grace branch in the AppState handler resumes
      // within PIP_EXPAND_GRACE_MS.
    });
    return () => unsub();
  }, [store, pauseAllRegistered]);

  // Insert new videos arriving from sync while the feed is open (plan 5.5).
  // Diff after every completed sync (lastSyncAt changes), not by count: a sync
  // that adds one video and flags another missing keeps the count unchanged.
  const lastSyncAt = useLibraryStore((s) => s.lastSyncAt);
  const prevSyncRef = useRef<number | null>(null);
  useEffect(() => {
    const prev = prevSyncRef.current;
    prevSyncRef.current = lastSyncAt;
    if (prev == null || lastSyncAt == null || lastSyncAt === prev) {
      return;
    }
    const queue = new Set(store.getState().queue);
    const newIds: string[] = [];
    for (const id of useLibraryStore.getState().videos.keys()) {
      if (!queue.has(id)) {
        newIds.push(id);
      }
    }
    if (newIds.length > 0) {
      store.getState().insertNewVideos(newIds);
    }
  }, [lastSyncAt, store]);

  // The queue is frozen per session, but a hide-watched toggle is an explicit
  // request to change what the feed contains — rebuild the GENERAL feed when
  // it flips (folder/liked feeds are unaffected by the setting).
  const hideWatchedRef = useRef(hideWatched);
  useEffect(() => {
    const changed = hideWatchedRef.current !== hideWatched;
    hideWatchedRef.current = hideWatched;
    if (changed && scope === 'general') {
      store.getState().rebuild();
    }
  }, [hideWatched, scope, store]);

  // Prompt 5: a decoy <-> real session switch rebuilds whatever feed is open
  // (the queue is frozen per session, so it would otherwise keep ids the new
  // session must not show). The epoch is bumped AFTER the library rebuild.
  const decoyEpoch = useDecoyStore((s) => s.epoch);
  const decoyEpochRef = useRef(decoyEpoch);
  useEffect(() => {
    if (decoyEpochRef.current !== decoyEpoch) {
      decoyEpochRef.current = decoyEpoch;
      store.getState().rebuild();
    }
  }, [decoyEpoch, store]);

  // v6.0 — REFRESH: pull-to-refresh on the feed, and re-pressing the Videos
  // (home) tab, re-scan the library and rebuild the queue. A failed scan
  // surfaces the same toast the Folders tab uses; a busy scan is silent
  // (the spinner simply ends).
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);
  const doRefresh = useCallback(async () => {
    if (refreshingRef.current) {
      return;
    }
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      const outcome = await syncLibrary({ manual: true });
      if (outcome.status === 'failed') {
        useUiStore.getState().showToast(strings.syncFailedToast);
      } else if (outcome.status === 'ok') {
        store.getState().rebuild();
      }
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }, [store]);

  // The tab re-press signal (only the home tab owns the general feed).
  const videosRefreshAt = useUiStore((s) => s.videosRefreshAt);
  const refreshSeqRef = useRef(videosRefreshAt);
  useEffect(() => {
    if (videosRefreshAt !== refreshSeqRef.current) {
      refreshSeqRef.current = videosRefreshAt;
      if (scope === 'general') {
        void doRefresh();
      }
    }
  }, [videosRefreshAt, scope, doRefresh]);

  // Opening a sheet pauses the video; closing resumes only if it was playing.
  // Only the NOTES sheet pauses; every other button leaves playback alone.
  const pausingSheet = activeSheet === 'comments';
  useEffect(() => {
    const player = playersRef.current.get(activeIndex) ?? null;
    if (pausingSheet) {
      wasPlayingBeforeSheetRef.current = player?.playing ?? false;
      player?.pause();
    } else {
      // v7.0.0 — the global activeSheet state also drives every OTHER mounted
      // feed (the home feed behind a pushed scoped feed): only the focused,
      // unlocked screen may resume.
      if (
        wasPlayingBeforeSheetRef.current &&
        player &&
        focusedRef.current &&
        !useLockStore.getState().locked
      ) {
        void player.play();
      }
      wasPlayingBeforeSheetRef.current = false;
    }
  }, [pausingSheet, activeIndex]);

  const sheetVideo = useLibraryStore((s) =>
    sheetVideoId ? (s.videos.get(sheetVideoId) ?? null) : null,
  );
  const sheetFolderRow = useLibraryStore((s) =>
    sheetVideo ? (s.folders.get(sheetVideo.folder_id) ?? null) : null,
  );
  // 8.2.0 — the user's device-folder name wins in the More sheet's folder row.
  const folderNames = useFolderOverridesStore((s) => s.names);
  const sheetFolderName = sheetFolderRow
    ? folderDisplayName(sheetFolderRow.id, sheetFolderRow.display_name, folderNames)
    : null;
  const orderedIds = useFeedStore((s) => s.orderedIds);
  const libraryHasVideos = useLibraryStore((s) => {
    for (const v of s.videos.values()) {
      if (isLibraryVisible(v)) {
        return true;
      }
    }
    return false;
  });

  const emptyMessage = useMemo(() => {
    // 8.2.1 — the launcher staged a FILTERED list and it came out empty: say
    // that, instead of «this folder has no videos».
    if (scope === 'folder' && orderedIds) {
      return strings.emptyFilterFeed;
    }
    if (scope === 'liked') {
      return strings.emptyLiked;
    }
    if (scope === 'encrypted') {
      return strings.emptyEncrypted;
    }
    if (scope === 'folder') {
      return strings.emptyFolder;
    }
    if (scope === 'hidden') {
      return strings.hiddenEmpty;
    }
    // General + hide-watched + everything seen: point at the setting instead
    // of the misleading "allow access / rescan" message.
    if (hideWatched && libraryHasVideos) {
      return strings.emptyUnseenGeneral;
    }
    return strings.emptyGeneral;
  }, [scope, hideWatched, libraryHasVideos, orderedIds]);

  if (!hydrated) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.textSecondary} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <FocusedLightStatusBar />
      <FeedList
        emptyMessage={emptyMessage}
        onBack={canGoBack ? () => router.back() : null}
        players={playersRef.current}
        registerPlayer={registerPlayer}
        refreshing={refreshing}
        onRefresh={() => void doRefresh()}
        emptyAction={
          scope === 'general'
            ? { label: strings.rescanLibraryAction, onPress: () => void doRefresh() }
            : null
        }
      />

      {/* Clean mode: only a faint 48dp restore button at the bottom-right (plan 6.2) */}
      {cleanMode ? (
        <View
          style={[styles.cleanRestoreRow, { bottom: bottomInset + 96 }]}
          pointerEvents="box-none"
        >
          <Pressable
            style={styles.cleanRestore}
            hitSlop={8}
            onPress={() => useUiStore.getState().setCleanMode(false)}
            accessibilityRole="button"
            accessibilityLabel={strings.a11yExitCleanModeButton}
          >
            <Icon name="eye" size={24} color={colors.text} />
          </Pressable>
        </View>
      ) : null}

      <TouchLock hidden={cleanMode || activeSheet !== null} />

      {/* Loading overlay during share cache-copy (plan 5.10) */}
      {shareBusy ? (
        <View style={styles.overlay} pointerEvents="auto">
          <ActivityIndicator color={colors.text} />
        </View>
      ) : null}

      <SpeedSheet
        visible={screenFocused && activeSheet === 'speed'}
        currentRate={
          sheetVideo
            ? effectivePlaybackRate(
                sheetVideo.playback_rate,
                sheetVideo.playback_rate_custom,
                defaultSpeed,
              )
            : 1
        }
        onClose={() => useUiStore.getState().closeSheet()}
        onSelect={(rate) => {
          if (sheetVideoId) {
            void useLibraryStore.getState().setPlaybackRate(sheetVideoId, rate);
          }
          useUiStore.getState().closeSheet();
        }}
      />

      <CommentsSheet
        visible={screenFocused && activeSheet === 'comments'}
        videoId={sheetVideoId}
        onClose={() => useUiStore.getState().closeSheet()}
        getPositionMs={() => {
          const p = playersRef.current.get(store.getState().activeIndex);
          return p ? notePositionFromSeconds(p.currentTime) : null;
        }}
        onSeek={(ms) => {
          const p = playersRef.current.get(store.getState().activeIndex);
          if (p) {
            p.currentTime = ms / 1000;
            wasPlayingBeforeSheetRef.current = true; // resume from the note
          }
          useUiStore.getState().closeSheet();
        }}
      />

      <MoreSheet
        visible={screenFocused && activeSheet === 'more'}
        video={sheetVideo}
        folderName={sheetFolderName}
        onClose={() => useUiStore.getState().closeSheet()}
        onMarkUnseen={() => {
          if (sheetVideoId) {
            void useLibraryStore
              .getState()
              .markUnseen(sheetVideoId)
              .then(() => useUiStore.getState().showToast(strings.markedUnseenToast))
              .catch(() => useUiStore.getState().showToast(strings.bulkFailedToast));
          }
        }}
        onSpeed={() => useUiStore.getState().openSheet('speed', sheetVideoId)}
        onAddToFolder={() => {
          // v6.5 — capture the video, close the more sheet, show the picker.
          setAddToFolderFor(sheetVideoId);
          useUiStore.getState().closeSheet();
        }}
        onRename={(name) => {
          if (sheetVideoId) {
            void useLibraryStore
              .getState()
              .setCustomName(sheetVideoId, name)
              .then(() =>
                useUiStore
                  .getState()
                  .showToast(name == null ? strings.renameClearedToast : strings.renameDoneToast),
              )
              .catch(() => useUiStore.getState().showToast(strings.bulkFailedToast));
          }
        }}
        onDelete={() => {
          const v = sheetVideo;
          if (!v) {
            return;
          }
          appAlert(
            strings.deleteVideoConfirmTitle,
            `${strings.deleteVideoConfirmBody}\n${v.custom_name ?? v.filename}`,
            [
              { text: strings.cancel, style: 'cancel' },
              {
                text: strings.delete,
                style: 'destructive',
                onPress: () => {
                  void deleteVideosFromDevice([v.id]).then((outcome) => {
                    const ui = useUiStore.getState();
                    if (outcome === 'ok') {
                      // Gone from the gallery — also leave the open queue.
                      store.getState().removeFromQueue(v.id);
                      ui.showToast(strings.deleteDoneToast);
                    } else if (outcome === 'denied') {
                      ui.showToast(strings.deleteDeniedToast);
                    } else {
                      ui.showToast(strings.deleteFailedToast);
                    }
                  });
                },
              },
            ],
          );
        }}
        onToggleHidden={() => {
          const v = sheetVideo;
          // The row is hidden in a decoy session; guard the action too.
          if (!v || useDecoyStore.getState().active) {
            return;
          }
          const willHide = v.is_hidden === 0;
          const id = v.id;
          void useLibraryStore
            .getState()
            .setVideoHidden(id, willHide)
            .then((outcome) => {
              if (outcome === 'no-op') {
                return;
              }
              if (outcome === 'ok') {
                const ui = useUiStore.getState();
                if (willHide) {
                  // The hidden feed is the only scope that keeps it.
                  if (store.getState().scope !== 'hidden') {
                    store.getState().removeFromQueue(id);
                  }
                  ui.showToast(strings.movedToHiddenToast);
                } else {
                  // Un-hide relinks the row to a NEW gallery asset id.
                  store.getState().removeFromQueue(id);
                  ui.showToast(strings.unhiddenToast);
                }
              } else if (outcome === 'denied') {
                useUiStore.getState().showToast(strings.hideDeniedToast);
              } else if (outcome === 'no-permission') {
                useUiStore.getState().showToast(strings.unhideNoPermissionToast);
              } else {
                useUiStore
                  .getState()
                  .showToast(willHide ? strings.hideFailedToast : strings.unhideFailedToast);
              }
            })
            .catch(
              guardBulkFailure('hide', () => {
                useUiStore
                  .getState()
                  .showToast(willHide ? strings.hideFailedToast : strings.unhideFailedToast);
              }),
            );
        }}
        onMakeAppOnly={() => {
          const v = sheetVideo;
          // The row is hidden in a decoy session; guard the action too.
          if (!v || useDecoyStore.getState().active) {
            return;
          }
          const id = v.id;
          void useLibraryStore
            .getState()
            .setVideoAppOnly(id)
            .then((outcome) => {
              if (outcome === 'no-op') {
                return;
              }
              const ui = useUiStore.getState();
              if (outcome === 'ok') {
                // The video KEEPS its folder, its id and its queue slot — only
                // the file moved into the app sandbox (the row's uri follows).
                ui.showToast(strings.madeAppOnlyToast);
              } else if (outcome === 'denied') {
                ui.showToast(strings.appOnlyDeniedToast);
              } else if (outcome === 'no-permission') {
                ui.showToast(strings.bulkNoPermissionToast);
              } else {
                ui.showToast(strings.appOnlyFailedToast);
              }
            })
            .catch(
              guardBulkFailure('app-only', () => {
                useUiStore.getState().showToast(strings.appOnlyFailedToast);
              }),
            );
        }}
        onExportToGallery={() => {
          const v = sheetVideo;
          if (!v) {
            return;
          }
          const id = v.id;
          // An app-only video is going HOME (back to the phone gallery); the
          // toast must say so instead of "saved to gallery".
          const wasAppOnly = v.storage === 'private' && v.is_hidden === 0 && v.is_private === 1;
          void useLibraryStore
            .getState()
            .movePrivateToGallery(id)
            .then((outcome) => {
              if (outcome === 'ok') {
                // The row was relinked to a new gallery id — this id is stale.
                store.getState().removeFromQueue(id);
                useUiStore
                  .getState()
                  .showToast(wasAppOnly ? strings.backToLibraryToast : strings.saveToGalleryToast);
              } else if (outcome === 'no-permission') {
                useUiStore.getState().showToast(strings.saveToGalleryNoPermissionToast);
              } else if (outcome !== 'no-op') {
                useUiStore.getState().showToast(strings.saveToGalleryFailedToast);
              }
            })
            .catch(
              guardBulkFailure('export', () => {
                useUiStore.getState().showToast(strings.saveToGalleryFailedToast);
              }),
            );
        }}
      />

      {/* v6.5 — «إضافة إلى مجلد»: the user-folder picker (opened from the
          more sheet; the captured id survives the more sheet's close). */}
      <AddToFolderSheet
        visible={addToFolderFor != null}
        videoId={addToFolderFor}
        onClose={() => setAddToFolderFor(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  // Physical right, ABOVE the nav capsule and the progress bar (the old
  // bottom-12 spot sat under the capsule / gesture bar). An LTR full-width
  // row is swap-proof under RTL, like TopBar and TouchLock.
  cleanRestoreRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    direction: 'ltr',
    alignItems: 'flex-end',
    zIndex: 60,
    elevation: 60,
  },
  cleanRestore: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    // A visible glass circle: the bare 0.6-opacity icon vanished on bright video.
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  overlay: {
    ...absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
  },
});
