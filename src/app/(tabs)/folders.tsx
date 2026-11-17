import { useCallback, useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FolderCard } from '@/features/folders/FolderCard';
import { VideoGrid } from '@/features/folders/VideoGrid';
import { SyncProgressBar } from '@/features/sync/SyncProgressBar';
import { LeakBanner } from '@/features/library/LeakBanner';
import { useHiddenAccess } from '@/features/security/useHiddenAccess';
import {
  PSEUDO_ALL,
  PSEUDO_LIKED,
  computeFolderCounts,
  computeHiddenCount,
  computePseudoCounts,
  useLibraryStore,
} from '@/state/libraryStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useVaultStore } from '@/state/vaultStore';
import { syncLibrary } from '@/services/mediaSync';
import { isLibraryVisible } from '@/domain/visibility';
import { matchesQuery } from '@/domain/search';
import type { VideoRow } from '@/data/types';
import { stagePendingFeedQueue } from '@/state/pendingQueue';
import { strings } from '@/ui/strings.ar';
import { useUiStore } from '@/state/uiStore';
import { Icon } from '@/ui/Icon';
import { useAccent } from '@/ui/useAccent';
import { useDebouncedValue } from '@/ui/useDebouncedValue';
import { colors, fonts, fontSizes, radius, spacing, withAlpha } from '@/ui/theme';

/**
 * Folders screen (plan 6.3): grid of folder cards, first two pseudo-folders
 * (all videos + liked) and — v2.1 — the hidden-folder pseudo card (shown only
 * while the setting says so), sorted by unseen count desc then name.
 * Pull-to-refresh triggers a rescan. Empty library state with a rescan button.
 *
 * Phase 5: library search — a query replaces the folder grid with a video grid
 * of filename matches (Arabic-normalized: tashkeel/tatweel/case/whitespace).
 *
 * v6.3 — SEQUENTIAL SEARCH PLAYBACK (request #1): tapping a result stages
 * the WHOLE result list (in its displayed order, newest first) as the feed
 * queue, so every video under the same search plays back-to-back — the
 * tapped one first, its result-neighbors one swipe away, auto-advance
 * walking the list. The route still targets the video's own folder, so a
 * remount without the staged queue (state restore) falls back to the
 * folder feed like before.
 */
export default function FoldersTab() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const accent = useAccent();
  const videos = useLibraryStore((s) => s.videos);
  const folders = useLibraryStore((s) => s.folders);
  const commentCounts = useLibraryStore((s) => s.commentCounts);
  const syncing = useLibraryStore((s) => s.syncing);
  const syncProgress = useLibraryStore((s) => s.syncProgress);
  const hiddenFolderVisible = useSettingsStore((s) => s.hiddenFolderVisible);
  const vaultImages = useVaultStore((s) => s.images);
  const vaultFiles = useVaultStore((s) => s.files);
  const { openHidden, prompt: hiddenPrompt } = useHiddenAccess();
  const [rescanning, setRescanning] = useState(false);
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const showToast = useUiStore((s) => s.showToast);

  const folderCounts = useMemo(() => computeFolderCounts(videos), [videos]);
  const pseudo = useMemo(() => computePseudoCounts(videos), [videos]);
  const hiddenCount = useMemo(() => computeHiddenCount(videos), [videos]);

  const visibleFolders = useMemo(() => {
    type FolderCardEntry = {
      id: string;
      title: string;
      counts: { total: number; unseen: number };
      variant: 'folder' | 'all' | 'liked' | 'hidden' | 'images' | 'files';
      countUnit?: string;
    };
    const list: FolderCardEntry[] = [
      {
        id: PSEUDO_ALL,
        title: strings.allVideos,
        counts: pseudo.all,
        variant: 'all',
      },
      {
        id: PSEUDO_LIKED,
        title: strings.liked,
        counts: pseudo.liked,
        variant: 'liked',
      },
      // v3.5 — the app-private vaults: filled ONLY by their in-screen add
      // button, never scanned into the reels feed.
      {
        id: 'vault-images',
        title: strings.vaultImagesTitle,
        counts: { total: vaultImages.length, unseen: 0 },
        variant: 'images',
        countUnit: strings.vaultImagesUnit,
      },
      {
        id: 'vault-files',
        title: strings.vaultFilesTitle,
        counts: { total: vaultFiles.length, unseen: 0 },
        variant: 'files',
        countUnit: strings.vaultFilesUnit,
      },
    ];
    if (hiddenFolderVisible) {
      list.push({
        id: 'hidden',
        title: strings.hiddenFolder,
        counts: { total: hiddenCount, unseen: 0 },
        variant: 'hidden',
      });
    }
    const real: FolderCardEntry[] = Array.from(folders.values())
      .map((f) => ({ folder: f, counts: folderCounts[f.id] ?? { total: 0, unseen: 0 } }))
      .filter((entry) => entry.counts.total > 0) // zero visible videos -> hidden
      .map((entry) => ({
        id: entry.folder.id,
        title: entry.folder.display_name,
        counts: entry.counts,
        variant: 'folder' as const,
      }));
    real.sort((a, b) => {
      if (b.counts.unseen !== a.counts.unseen) {
        return b.counts.unseen - a.counts.unseen;
      }
      return a.title.localeCompare(b.title, 'ar');
    });
    return [...list, ...real];
  }, [folders, folderCounts, pseudo, hiddenFolderVisible, hiddenCount, vaultImages, vaultFiles]);

  const rescan = useCallback(async () => {
    setRescanning(true);
    const outcome = await syncLibrary({ manual: true });
    setRescanning(false);
    // F18: a failed scan must not stay silent here either.
    if (outcome.status === 'failed') {
      showToast(`${strings.syncFailedToast} (${outcome.error.message})`);
    } else if (outcome.status === 'skipped' && outcome.reason === 'busy') {
      showToast(strings.syncBusyToast);
    }
  }, [showToast]);

  // Phase 5 — search results (null = no query, folder grid is the default view).
  // v2.1: hidden videos never show up in search.
  // v5.6 — the matcher runs on a DEBOUNCED query: typing no longer rescans
  // the whole library on every keystroke (the raw query still clears the
  // results instantly). 180ms ≈ two frames of a fast typist.
  const debouncedQuery = useDebouncedValue(query, 180);
  const searchQuery = query.trim() === '' ? '' : debouncedQuery;
  const searchResults = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) {
      return null;
    }
    const list: VideoRow[] = [];
    for (const v of videos.values()) {
      // v6.1 — search matches the DISPLAY name first, falling back to the
      // file's original filename so renamed videos stay findable either way.
      const display = v.custom_name ?? v.filename;
      if (isLibraryVisible(v) && (matchesQuery(display, q) || matchesQuery(v.filename, q))) {
        list.push(v);
      }
    }
    list.sort((a, b) => b.file_created_at - a.file_created_at);
    return list;
  }, [videos, searchQuery]);

  const isEmpty = videos.size === 0;
  // v3.6 — the header count chip: every visible video, live.
  const totalVisible = useMemo(() => {
    let n = 0;
    for (const v of videos.values()) {
      if (isLibraryVisible(v)) {
        n += 1;
      }
    }
    return n;
  }, [videos]);

  const refreshControl = (
    <RefreshControl
      refreshing={rescanning}
      onRefresh={() => void rescan()}
      tintColor={colors.textSecondary}
    />
  );

  // v3.0 — stable handler for search-result taps (keeps grid cells memoized).
  // v6.3 — stage the SEARCH RESULTS as the queue (request #1): videos under
  // the same search play one after another, in the displayed order.
  const openVideoInItsFolder = useCallback(
    (videoId: string) => {
      if (searchResults) {
        stagePendingFeedQueue(searchResults.map((v) => v.id));
      }
      // Route through the video's own folder (full context for the fallback
      // path, immune to the general feed's hide-watched filter).
      const folderId = videos.get(videoId)?.folder_id ?? 'unsorted';
      router.push(`/feed/${folderId}?startVideoId=${videoId}`);
    },
    [videos, router, searchResults],
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.headerRow}>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.header}>{strings.foldersTitle}</Text>
          <View style={styles.headerChip}>
            <Icon name="videocam-outline" size={13} color={colors.textSecondary} />
            <Text style={styles.headerChipText}>
              {totalVisible} {strings.videosCount}
            </Text>
          </View>
        </View>
        {syncing ? (
          <Text style={styles.syncingText}>
            {strings.rescaning} {syncProgress != null ? `(${syncProgress})` : ''}
          </Text>
        ) : null}
      </View>
      {/* Scan progress (Phase 3): indeterminate bar under the header; the
          text above carries the live found-count. */}
      <SyncProgressBar style={styles.syncBar} />

      {/* v3.2 — gallery-leak warning + one-tap fix (exposed originals of
          private videos that an older build failed to delete). */}
      <LeakBanner />

      {/* Phase 5 — library search bar (v3.6: elevated + accent focus ring) */}
      <View style={styles.searchRow}>
        <View
          style={[
            styles.searchBar,
            // v5.6 — the focus ring follows the USER'S accent (it was pinned
            // to the hardcoded default red before).
            searchFocused && { borderColor: withAlpha(accent, 0.55) },
          ]}
        >
          <Icon
            name="search"
            size={18}
            color={searchFocused ? accent : colors.textSecondary}
          />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder={strings.searchPlaceholder}
            placeholderTextColor={colors.textSecondary}
            autoCorrect={false}
            returnKeyType="search"
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            accessibilityLabel={strings.searchPlaceholder}
          />
          {query.length > 0 ? (
            <Pressable
              onPress={() => setQuery('')}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={strings.a11yClearSearch}
            >
              <Icon name="close" size={18} color={colors.textSecondary} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {searchResults ? (
        // v3.0 — the grid virtualizes itself; the pull-to-refresh control and
        // the keyboard-tap policy forward straight into its FlatList.
        <>
          <Text style={[styles.resultsTitle, { paddingHorizontal: spacing.lg }]}>
            {strings.searchResults} · {searchResults.length} {strings.videosCount}
          </Text>
          {searchResults.length === 0 ? (
            <Text style={styles.searchEmpty}>{strings.searchEmpty}</Text>
          ) : (
            <VideoGrid
              style={styles.gridFlex}
              videos={searchResults}
              commentCounts={commentCounts}
              onVideoPress={openVideoInItsFolder}
              contentContainerStyle={styles.gridWrap}
              refreshControl={refreshControl}
              keyboardShouldPersistTaps="handled"
            />
          )}
        </>
      ) : isEmpty ? (
        <ScrollView
          contentContainerStyle={styles.emptyWrap}
          refreshControl={refreshControl}
        >
          <Text style={styles.emptyTitle}>{strings.emptyLibrary}</Text>
          <Text style={styles.emptyBody}>{strings.emptyLibraryHint}</Text>
          <Pressable style={styles.rescanButton} onPress={() => void rescan()} accessibilityRole="button">
            <Text style={styles.rescanText}>{strings.rescan}</Text>
          </Pressable>
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={styles.gridWrap}
          refreshControl={refreshControl}
        >
          <View style={styles.grid}>
            {visibleFolders.map((entry) => (
              <View key={entry.id} style={styles.cell}>
                <FolderCard
                  title={entry.title}
                  counts={entry.counts}
                  variant={entry.variant}
                  countUnit={entry.countUnit}
                  onPress={() => {
                    if (entry.id === PSEUDO_ALL) {
                      // Pseudo folder for the general feed = home tab.
                      router.push('/');
                    } else if (entry.id === PSEUDO_LIKED) {
                      router.push('/feed/liked');
                    } else if (entry.id === 'vault-images') {
                      router.push('/vault/images');
                    } else if (entry.id === 'vault-files') {
                      router.push('/vault/files');
                    } else if (entry.id === 'hidden') {
                      openHidden();
                    } else {
                      router.push(`/folder/${entry.id}`);
                    }
                  }}
                />
              </View>
            ))}
          </View>
        </ScrollView>
      )}

      {/* Hidden-folder password gate (from useHiddenAccess). */}
      {hiddenPrompt}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  header: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.title,
  },
  headerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
  },
  headerChipText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
  },
  syncingText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
  },
  syncBar: {
    marginHorizontal: spacing.lg,
  },
  searchRow: {
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.elevated,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    minHeight: 48,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    paddingVertical: 0, // Android: vertically center inside the pill
  },
  resultsTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    marginBottom: spacing.sm,
  },
  searchEmpty: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    textAlign: 'center',
    marginTop: spacing.xxl,
  },
  gridWrap: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  gridFlex: {
    flex: 1,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  cell: {
    width: '47.5%',
    flexGrow: 1,
  },
  emptyWrap: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xxl,
    gap: spacing.md,
  },
  emptyTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
    textAlign: 'center',
  },
  emptyBody: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    textAlign: 'center',
  },
  rescanButton: {
    backgroundColor: colors.elevated,
    borderRadius: 12,
    paddingHorizontal: spacing.xl,
    minHeight: 48,
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  rescanText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
});
