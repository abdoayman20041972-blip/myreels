import { useCallback, useEffect, useMemo, useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, Platform } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import * as NavigationBar from 'expo-navigation-bar';
import type { VideoPlayer } from 'expo-video';
import { FeedList, type PlayerRegistry } from './FeedList';
import { SpeedSheet } from './SpeedSheet';
import { CommentsSheet } from './CommentsSheet';
import { MoreSheet } from './MoreSheet';
import {
  createFeedStore,
  FeedStoreContext,
  useFeedStore,
  type FeedScope,
  type FeedStore,
} from '@/state/feedStore';
import { useLibraryStore } from '@/state/libraryStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { effectivePlaybackRate } from '@/domain/playbackRate';
import { strings } from '@/ui/strings.ar';
import { Icon } from '@/ui/Icon';
import { absoluteFill, colors } from '@/ui/theme';

/**
 * Shared feed screen used by the home tab and the scoped /feed/[scope] route.
 * FeedScreen itself only creates the per-instance feed store and provides it
 * via context; ALL consumers (useFeedStore/useFeedStoreInstance) must live in
 * FeedScreenInner or deeper — a React context provider rendered by a
 * component applies to its children, never to the component itself.
 * FeedScreenInner owns: the screen-local player registry, immersive
 * navigation bar, sheets, share overlay, sheet-open and
 * focus/blur pause/resume of the active player.
 *
 * The home-tab feed stays mounted while other screens are shown on top, so it
 * must pause when it loses focus (tab switch or a pushed route) and resume only
 * if it was playing — otherwise two players could be audible at once (plan 6.2:
 * only the active item plays).
 */
export type FeedScreenProps = {
  scope: FeedScope;
  folderId?: string | null;
  startVideoId?: string | null;
  canGoBack?: boolean;
};

/** How many feed screens are currently focused (0 -> restore the system nav bar). */
let focusedFeedScreens = 0;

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
  const hideWatched = useSettingsStore((s) => s.hideWatched);
  const defaultSpeed = useSettingsStore((s) => s.defaultSpeed);
  const wasPlayingBeforeSheetRef = useRef(false);
  const wasPlayingBeforeBlurRef = useRef(false);

  const playersRef = useRef<PlayerRegistry>(new Map());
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

  // Open (freeze) the queue once per mount.
  useEffect(() => {
    store.getState().openFeed({ scope, folderId, startVideoId });
    const players = playersRef.current;
    return () => {
      store.getState().reset();
      players.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pause when this screen loses focus (tab switch / route pushed on top);
  // resume only if it was playing before. Keep-awake follows playback state.
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS === 'android') {
        focusedFeedScreens += 1;
        NavigationBar.setVisibilityAsync('hidden').catch(() => {});
      }
      const store2 = store;
      if (wasPlayingBeforeBlurRef.current) {
        wasPlayingBeforeBlurRef.current = false;
        const player = playersRef.current.get(store2.getState().activeIndex);
        if (player) {
          void player.play();
        }
      }
      return () => {
        if (Platform.OS === 'android') {
          focusedFeedScreens -= 1;
          if (focusedFeedScreens === 0) {
            NavigationBar.setVisibilityAsync('visible').catch(() => {});
          }
        }
        const player = playersRef.current.get(store2.getState().activeIndex);
        wasPlayingBeforeBlurRef.current = player?.playing ?? false;
        player?.pause();
      };
    }, [store]),
  );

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
      if (v.is_missing === 0) {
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
        visible={activeSheet === 'speed'}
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
        visible={activeSheet === 'comments'}
        videoId={sheetVideoId}
        onClose={() => useUiStore.getState().closeSheet()}
      />

      <MoreSheet
        visible={activeSheet === 'more'}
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
    right: 8,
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
