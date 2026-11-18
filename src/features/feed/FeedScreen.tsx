import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Pressable, StyleSheet, View } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import type { VideoPlayer } from 'expo-video';
import { FeedList, type PlayerRegistry } from './FeedList';
import { SpeedSheet } from './SpeedSheet';
import { CommentsSheet } from './CommentsSheet';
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
import { syncLibrary } from '@/services/mediaSync';
import { effectivePlaybackRate } from '@/domain/playbackRate';
import { shouldResumePlayback } from '@/domain/resumeAudio';
import { isLibraryVisible } from '@/domain/visibility';
import { strings } from '@/ui/strings.ar';
import { Icon } from '@/ui/Icon';
import { absoluteFill, colors } from '@/ui/theme';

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
  const registerPlayer = useCallback(
    (index: number, player: VideoPlayer | null) => {
      if (player) {
        playersRef.current.set(index, player);
      } else {
        playersRef.current.delete(index);
      }
    },
    [],
  );

  const activeIndex = useFeedStore((s) => s.activeIndex);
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
        if (player) {
          void player.play();
        }
      }
      return () => {
        focusedRef.current = false;
        store.getState().setScreenFocused(false);
        const player = playersRef.current.get(store2.getState().activeIndex);
        wasPlayingBeforeBlurRef.current = player?.playing ?? false;
        player?.pause();
      };
    }, [store]),
  );

  // v2.3.2 — background/foreground playback policy, moved here from VideoItem
  // so the SCREEN FOCUS decides: on entering the background the active player
  // pauses; on return it resumes only when this screen is focused (never
  // behind the Settings/Folders tab), was actually playing before, and the
  // app lock is not up. Anything else stays paused — no stray audio from a
  // feed the user cannot see.
  // v3.1 — the session mute state is NO LONGER touched here: whatever the
  // user chose (muted / unmuted) survives every background stint and only a
  // full app kill resets it.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const player = playersRef.current.get(store.getState().activeIndex);
      if (state !== 'active') {
        wasPlayingBeforeBackgroundRef.current = player?.playing ?? false;
        player?.pause();
      } else if (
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
        player?.pause();
      }
    });
    return () => sub.remove();
  }, [store]);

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
  useEffect(() => {
    const player = playersRef.current.get(activeIndex) ?? null;
    if (activeSheet) {
      wasPlayingBeforeSheetRef.current = player?.playing ?? false;
      player?.pause();
    } else {
      if (wasPlayingBeforeSheetRef.current && player) {
        void player.play();
      }
      wasPlayingBeforeSheetRef.current = false;
    }
  }, [activeSheet, activeIndex]);

  const sheetVideo = useLibraryStore((s) =>
    sheetVideoId ? (s.videos.get(sheetVideoId) ?? null) : null,
  );
  const sheetFolderName = useLibraryStore((s) =>
    sheetVideo ? (s.folders.get(sheetVideo.folder_id)?.display_name ?? null) : null,
  );
  const libraryHasVideos = useLibraryStore((s) => {
    for (const v of s.videos.values()) {
      if (isLibraryVisible(v)) {
        return true;
      }
    }
    return false;
  });

  const emptyMessage = useMemo(() => {
    if (scope === 'liked') {
      return strings.emptyLiked;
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
  }, [scope, hideWatched, libraryHasVideos]);

  if (!hydrated) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.textSecondary} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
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
        <Pressable
          style={styles.cleanRestore}
          onPress={() => useUiStore.getState().setCleanMode(false)}
          accessibilityLabel={strings.a11yExitCleanModeButton}
        >
          <Icon name="eye" size={24} />
        </Pressable>
      ) : null}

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
      />

      <MoreSheet
        visible={screenFocused && activeSheet === 'more'}
        video={sheetVideo}
        folderName={sheetFolderName}
        onClose={() => useUiStore.getState().closeSheet()}
        onMarkUnseen={() => {
          if (sheetVideoId) {
            void useLibraryStore.getState().markUnseen(sheetVideoId);
            useUiStore.getState().showToast(strings.markedUnseenToast);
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
            void useLibraryStore.getState().setCustomName(sheetVideoId, name);
            useUiStore
              .getState()
              .showToast(name == null ? strings.renameClearedToast : strings.renameDoneToast);
          }
        }}
        onDelete={() => {
          const v = sheetVideo;
          if (!v) {
            return;
          }
          Alert.alert(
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
          if (!v) {
            return;
          }
          const willHide = v.is_hidden === 0;
          const id = v.id;
          void useLibraryStore.getState().setVideoHidden(id, willHide).then((outcome) => {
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
          });
        }}
        onMakeAppOnly={() => {
          const v = sheetVideo;
          if (!v) {
            return;
          }
          const id = v.id;
          void useLibraryStore.getState().setVideoAppOnly(id).then((outcome) => {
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
          });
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
          void useLibraryStore.getState().movePrivateToGallery(id).then((outcome) => {
            if (outcome === 'ok') {
              // The row was relinked to a new gallery id — this id is stale.
              store.getState().removeFromQueue(id);
              useUiStore
                .getState()
                .showToast(
                  wasAppOnly ? strings.backToLibraryToast : strings.saveToGalleryToast,
                );
            } else if (outcome === 'no-permission') {
              useUiStore.getState().showToast(strings.saveToGalleryNoPermissionToast);
            } else if (outcome !== 'no-op') {
              useUiStore.getState().showToast(strings.saveToGalleryFailedToast);
            }
          });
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
  cleanRestore: {
    position: 'absolute',
    // v6.8.2 — right → end: the bubble sits on the SAME side as the action
    // rail (which is anchored at `end`) in both layout directions.
    end: 8,
    bottom: 12,
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.25,
    zIndex: 60,
  },
  overlay: {
    ...absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
  },
});
