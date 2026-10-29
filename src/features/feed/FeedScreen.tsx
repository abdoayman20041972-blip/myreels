import { useEffect, useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import * as NavigationBar from 'expo-navigation-bar';
import { FeedList, feedPlayerRegistry } from './FeedList';
import { SpeedSheet } from './SpeedSheet';
import { CommentsSheet } from './CommentsSheet';
import { MoreSheet } from './MoreSheet';
import { useFeedStore, type FeedScope } from '@/state/feedStore';
import { useLibraryStore } from '@/state/libraryStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { strings } from '@/ui/strings.ar';
import { Icon } from '@/ui/Icon';
import { absoluteFill, colors } from '@/ui/theme';

/**
 * Shared feed screen used by the home tab and the scoped /feed/[scope] route.
 * Owns: queue opening, immersive navigation bar, sheets, share overlay,
 * sheet-open pause/resume of the active player.
 */
export type FeedScreenProps = {
  scope: FeedScope;
  folderId?: string | null;
  startVideoId?: string | null;
  canGoBack?: boolean;
};

export function FeedScreen({
  scope,
  folderId = null,
  startVideoId = null,
  canGoBack = false,
}: FeedScreenProps): React.JSX.Element {
  const router = useRouter();
  const hydrated = useLibraryStore((s) => s.hydrated);
  const shareBusy = useUiStore((s) => s.shareBusy);
  const cleanMode = useUiStore((s) => s.cleanMode);
  const activeSheet = useUiStore((s) => s.activeSheet);
  const sheetVideoId = useUiStore((s) => s.sheetVideoId);
  const wasPlayingRef = useRef(false);

  // Open (freeze) the queue once per mount.
  useEffect(() => {
    useFeedStore.getState().openFeed({ scope, folderId, startVideoId });
    return () => {
      useFeedStore.getState().reset();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Insert new videos arriving from sync while the feed is open (plan 5.5).
  const videosCount = useLibraryStore((s) => s.videos.size);
  const prevCountRef = useRef(videosCount);
  useEffect(() => {
    if (videosCount > prevCountRef.current) {
      const videos = useLibraryStore.getState().videos;
      const known = new Set(useFeedStore.getState().queue);
      const newIds: string[] = [];
      for (const id of videos.keys()) {
        if (!known.has(id)) {
          newIds.push(id);
        }
      }
      if (newIds.length > 0) {
        useFeedStore.getState().insertNewVideos(newIds);
      }
    }
    prevCountRef.current = videosCount;
  }, [videosCount]);

  // Immersive navigation bar while the feed is visible (plan 6.1).
  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }
    NavigationBar.setVisibilityAsync('hidden').catch(() => {});
    return () => {
      NavigationBar.setVisibilityAsync('visible').catch(() => {});
    };
  }, []);

  // Opening a sheet pauses the video; closing resumes only if it was playing.
  const activeIndex = useFeedStore((s) => s.activeIndex);
  useEffect(() => {
    const player = feedPlayerRegistry.current?.get(activeIndex) ?? null;
    if (activeSheet) {
      wasPlayingRef.current = player?.playing ?? false;
      player?.pause();
    } else {
      if (wasPlayingRef.current && player) {
        void player.play();
      }
      wasPlayingRef.current = false;
    }
  }, [activeSheet, activeIndex]);

  const sheetVideo = useLibraryStore((s) =>
    sheetVideoId ? (s.videos.get(sheetVideoId) ?? null) : null,
  );
  const sheetFolderName = useLibraryStore((s) =>
    sheetVideo ? (s.folders.get(sheetVideo.folder_id)?.display_name ?? null) : null,
  );

  const emptyMessage =
    scope === 'liked'
      ? strings.emptyLiked
      : scope === 'folder'
        ? strings.emptyFolder
        : strings.emptyGeneral;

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
        currentRate={sheetVideo?.playback_rate ?? 1}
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
