import { useCallback, useMemo, useRef, useState, type ComponentRef } from 'react';
import { useDecoyStore } from '@/state/decoyStore';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FolderCard } from '@/features/folders/FolderCard';
import { DragGrid } from '@/features/folders/DragGrid';
import { FolderMetaSheet } from '@/features/folders/FolderMetaSheet';
import { VideoGrid } from '@/features/folders/VideoGrid';
import { CreateFolderSheet } from '@/features/folders/CreateFolderSheet';
import { SyncProgressBar } from '@/features/sync/SyncProgressBar';
import { ContinueCard } from '@/features/library/ContinueCard';
import { filterFolderEntries, likedFolderIdsOf, type LibraryFilter } from '@/domain/libraryFilter';
import { folderDisplayName, orderFolders } from '@/domain/folderOverrides';
import { computeFolderPreviews } from '@/domain/folderPreviews';
import { pickContinueVideo } from '@/domain/continueWatching';
import { LeakBanner } from '@/features/library/LeakBanner';
import { useHiddenAccess } from '@/features/security/useHiddenAccess';
import {
  PSEUDO_LIKED,
  computeFolderCounts,
  computePseudoCounts,
  useLibraryStore,
} from '@/state/libraryStore';
import { useUserFoldersStore, useVisibleUserFolders } from '@/state/userFoldersStore';
import { useFolderOverridesStore } from '@/state/folderOverridesStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useVaultStore } from '@/state/vaultStore';
import { syncLibrary } from '@/services/mediaSync';
import { isLibraryVisible } from '@/domain/visibility';
import { pluralizeCount, type CountForms } from '@/domain/arabicPlural';
import { hashtagRow, matchesQuery, normalizeSearchText, suggestTokens } from '@/domain/search';
import { isUserFolderNameTaken, usableFolderVideoIds } from '@/domain/userFolders';
import type { VideoRow } from '@/data/types';
import { stagePendingFeedQueue } from '@/state/pendingQueue';
import { strings } from '@/ui/strings.ar';
import { useUiStore } from '@/state/uiStore';
import { Icon, type IconName } from '@/ui/Icon';
import { IconChip } from '@/ui/IconChip';
import { useAccent, accentInk } from '@/ui/useAccent';
import { useDebouncedValue } from '@/ui/useDebouncedValue';
import { useKeyboardLift } from '@/ui/useKeyboardLift';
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
  // v6.5.1 — two-phase boot: the screen can mount while the library is
  // still hydrating in the background; `hydrated` gates the empty state so
  // a loading library never flashes as "مكتبة فارغة".
  const hydrated = useLibraryStore((s) => s.hydrated);
  const folders = useLibraryStore((s) => s.folders);
  const commentCounts = useLibraryStore((s) => s.commentCounts);
  const syncing = useLibraryStore((s) => s.syncing);
  const syncProgress = useLibraryStore((s) => s.syncProgress);
  const hiddenFolderVisible = useSettingsStore((s) => s.hiddenFolderVisible);
  const decoyActive = useDecoyStore((s) => s.active);
  const vaultImagesAll = useVaultStore((s) => s.images);
  // Prompt 5: a decoy session shows neither the images vault nor the hidden card.
  const vaultImages = useMemo(
    () => (decoyActive ? [] : vaultImagesAll),
    [decoyActive, vaultImagesAll],
  );
  const { openHidden, prompt: hiddenPrompt } = useHiddenAccess();
  const [rescanning, setRescanning] = useState(false);
  // 8.2.0 — the card's own ⋮ menu (rename, name only). Two ids so a device
  // folder and his own folder can never open the same sheet.
  const [deviceRenameId, setDeviceRenameId] = useState<string | null>(null);
  const [userRenameId, setUserRenameId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [libFilter, setLibFilter] = useState<LibraryFilter>('all');
  const [searchFocused, setSearchFocused] = useState(false);
  const [createSheetVisible, setCreateSheetVisible] = useState(false);
  const showToast = useUiStore((s) => s.showToast);
  // v6.5 — user-created folders («مجلداتي») + the search-suggestion settings.
  const userFolders = useVisibleUserFolders();
  // 8.2.0 — the user's names and order for the DEVICE folders (display only).
  const folderNames = useFolderOverridesStore((s) => s.names);
  const folderOrder = useFolderOverridesStore((s) => s.order);
  // v6.5.1 — hide the «مجلداتي» row until the folder store hydrated (same
  // flash-guard as the library above).
  const userFoldersHydrated = useUserFoldersStore((s) => s.hydrated);
  const recordSearchQuery = useSettingsStore((s) => s.recordSearchQuery);
  const searchSuggestionsEnabled = useSettingsStore((s) => s.searchSuggestionsEnabled);
  const searchHashtagsEnabled = useSettingsStore((s) => s.searchHashtagsEnabled);
  const searchHistoryAll = useSettingsStore((s) => s.searchHistory);
  // A decoy session never shows (or records) the real search history.
  const searchHistory = useMemo(
    () => (decoyActive ? [] : searchHistoryAll),
    [decoyActive, searchHistoryAll],
  );

  const folderCounts = useMemo(() => computeFolderCounts(videos), [videos]);
  const previewsByFolder = useMemo(() => computeFolderPreviews(videos.values()), [videos]);
  const pseudo = useMemo(() => computePseudoCounts(videos), [videos]);

  const visibleFolders = useMemo(() => {
    type FolderCardEntry = {
      id: string;
      title: string;
      counts: { total: number; unseen: number };
      variant: 'folder' | 'all' | 'liked' | 'hidden' | 'images' | 'encrypted';
      countForms?: CountForms;
    };
    const list: FolderCardEntry[] = [
      {
        id: PSEUDO_LIKED,
        title: strings.liked,
        counts: pseudo.liked,
        variant: 'liked',
      },
    ];
    // 8.2.0 — the «كل الفيديوهات» and «المشفرة» cards are GONE (his request):
    // the mixed feed is the home tab, and the encrypted videos stay reachable
    // in their own folder's «فيديوهات خاصة بالتطبيق» section and in each
    // video's More sheet.
    // v3.5 — the app-private vaults: filled ONLY by their in-screen add
    // button, never scanned into the reels feed. A decoy session has no
    // private-photos card at all (not even an empty one).
    if (!decoyActive) {
      list.push({
        id: 'vault-images',
        title: strings.vaultImagesTitle,
        counts: { total: vaultImages.length, unseen: 0 },
        variant: 'images',
        countForms: strings.imagesCountForms,
      });
    }
    if (hiddenFolderVisible && !decoyActive) {
      // v6.8.1 — the hidden card shows NO count anywhere in the app: the
      // FolderCard ignores counts for the `hidden` variant (no subtitle, no
      // badge, nothing in the a11y label either).
      list.push({
        id: 'hidden',
        title: strings.hiddenFolder,
        counts: { total: 0, unseen: 0 },
        variant: 'hidden',
      });
    }
    const real: FolderCardEntry[] = Array.from(folders.values())
      .map((f) => ({ folder: f, counts: folderCounts[f.id] ?? { total: 0, unseen: 0 } }))
      .filter((entry) => entry.counts.total > 0) // zero visible videos -> hidden
      .map((entry) => ({
        id: entry.folder.id,
        // 8.2.0 — the user's name wins; the sync's display_name is the fallback.
        title: folderDisplayName(entry.folder.id, entry.folder.display_name, folderNames),
        counts: entry.counts,
        variant: 'folder' as const,
      }));
    real.sort((a, b) => {
      if (b.counts.unseen !== a.counts.unseen) {
        return b.counts.unseen - a.counts.unseen;
      }
      return a.title.localeCompare(b.title, 'ar');
    });
    // 8.2.0 — a saved order (Settings > ترتيب المجلدات) wins over that sort;
    // folders it does not mention keep it, so nothing disappears.
    return [...list, ...orderFolders(real, folderOrder)];
  }, [folders, folderCounts, pseudo, hiddenFolderVisible, decoyActive, vaultImages, folderNames, folderOrder]);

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

  const likedFolderIds = useMemo(() => likedFolderIdsOf(videos.values()), [videos]);
  const shownFolders = useMemo(
    () => filterFolderEntries(visibleFolders, libFilter, likedFolderIds),
    [visibleFolders, libFilter, likedFolderIds],
  );
  const continueVideo = useMemo(() => pickContinueVideo(videos.values()), [videos]);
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

  // v6.5 — SUGGESTIONS & HASHTAGS: the display names of every visible
  // video feed the pure token logic (domain/search). Memoized on the videos
  // map — the same pass the search itself uses.
  const displayNames = useMemo(() => {
    const names: string[] = [];
    for (const v of videos.values()) {
      if (isLibraryVisible(v)) {
        names.push(v.custom_name ?? v.filename);
      }
    }
    return names;
  }, [videos]);
  const typingSuggestions = useMemo(
    () =>
      searchSuggestionsEnabled && query.trim() !== '' ? suggestTokens(query, displayNames, 8) : [],
    [searchSuggestionsEnabled, query, displayNames],
  );
  const idleChips = useMemo(
    () =>
      searchHashtagsEnabled && query.trim() === ''
        ? hashtagRow(searchHistory, displayNames, 12)
        : [],
    [searchHashtagsEnabled, query, searchHistory, displayNames],
  );

  // G-08 (phase-5 audit) — hashtagRow dedupes the recent searches by
  // NORMALIZED text (أحمد and احمد collapse into one chip), so the first
  // `searchHistory.length` chips are NOT necessarily the recent ones: a
  // library hashtag used to wear the clock icon and skip the history on
  // tap. Membership is checked against the normalized set instead.
  const recentSet = useMemo(
    () => new Set(searchHistory.map((q) => normalizeSearchText(q))),
    [searchHistory],
  );

  // v6.5 — the user-folder cards row («مجلداتي»): icon + name + live count.
  const userFolderCards = useMemo(
    () =>
      userFolders.map((f) => ({
        folder: f,
        count: usableFolderVideoIds(f.videoIds, videos).length,
      })),
    [userFolders, videos],
  );

  const refreshControl = (
    <RefreshControl
      refreshing={rescanning}
      onRefresh={() => void rescan()}
      tintColor={colors.textSecondary}
    />
  );

  // G-05 (phase-5 audit) — while the search field holds focus, the open
  // keyboard used to cover the last result rows with no way past it. The
  // results host now measures its REAL overlap with the keyboard
  // (useKeyboardLift) and the grid scrolls that much extra content; the
  // first drag also dismisses the keyboard (keyboardDismissMode below).
  const resultsRef = useRef<ComponentRef<typeof View> | null>(null);
  const keyboardLift = useKeyboardLift(resultsRef, searchFocused);

  // 8.2.0 — DRAG TO REORDER (his interaction: hold a card, drag it, drop it
  // where it belongs). The device grid persists to folder_order, his own
  // folders to user_folder_order/_decoy, and the pseudo cards (المعجب بها,
  // الصور الخاصة, المخفي) and the «مجلد جديد» tile are not draggable at all.
  const deviceDragIds = useMemo(
    () => visibleFolders.filter((entry) => entry.variant === 'folder').map((entry) => entry.id),
    [visibleFolders],
  );
  const persistDeviceOrder = useCallback(
    (next: string[]) => {
      void useFolderOverridesStore.getState().saveOrder(next).then((ok) => {
        if (!ok) {
          showToast(strings.folderSaveFailed);
        }
      });
    },
    [showToast],
  );
  const userDragIds = useMemo(() => userFolderCards.map(({ folder }) => folder.id), [userFolderCards]);
  const persistUserOrder = useCallback(
    (next: string[]) => {
      void useUserFoldersStore.getState().saveOrder(next).then((ok) => {
        if (!ok) {
          showToast(strings.folderSaveFailed);
        }
      });
    },
    [showToast],
  );

  const deviceRenameFolder = useMemo(
    () => visibleFolders.find((entry) => entry.id === deviceRenameId) ?? null,
    [visibleFolders, deviceRenameId],
  );
  const userRenameFolder = useMemo(
    () => userFolders.find((f) => f.id === userRenameId) ?? null,
    [userFolders, userRenameId],
  );

  // v3.0 — stable handler for search-result taps (keeps grid cells memoized).
  // v6.3 — stage the SEARCH RESULTS as the queue (request #1): videos under
  // the same search play one after another, in the displayed order.
  // v6.5 — a tapped result is a COMMITTED search: it joins the history.
  const openVideoInItsFolder = useCallback(
    (videoId: string) => {
      if (searchResults) {
        stagePendingFeedQueue(searchResults.map((v) => v.id));
        void recordSearchQuery(query);
      }
      // Route through the video's own folder (full context for the fallback
      // path, immune to the general feed's hide-watched filter).
      const folderId = videos.get(videoId)?.folder_id ?? 'unsorted';
      router.push(`/feed/${folderId}?startVideoId=${videoId}`);
    },
    [videos, router, searchResults, query, recordSearchQuery],
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.headerRow}>
        <View style={styles.headerTitleWrap}>
          <View>
            <Text style={styles.kicker}>{strings.welcomeKicker}</Text>
            <Text style={styles.header}>{strings.foldersTitle}</Text>
          </View>
          <View style={styles.headerChip}>
            <Icon name="videocam-outline" size={13} color={colors.textSecondary} />
            <Text style={styles.headerChipText}>
              {pluralizeCount(totalVisible, strings.videosCountForms)}
            </Text>
          </View>
        </View>
        {/* v6.8 — the scanning indicator lives IN the header as a compact
            pill at the END: the bar below keeps a FIXED height, so a
            background scan never pushes the search field down. */}
        {syncing ? (
          <View style={styles.scanPill} pointerEvents="none">
            <ActivityIndicator size="small" color={accent} />
            <Text style={styles.scanPillText} numberOfLines={1}>
              {strings.rescaning}
              {syncProgress != null ? ` (${syncProgress})` : ''}
            </Text>
          </View>
        ) : null}
        {/* v6.8.1 — the header «+» is GONE: creating a folder lives in ONE
            place now — the «مجلد جديد +» card at the START of «مجلداتي»
            (a one-tap thumb reach), so the header carries only the title
            and the scanning pill. */}
      </View>
      {/* Scan progress (Phase 3): indeterminate bar inside a FIXED-height
          host — appearing/disappearing can no longer shift the layout below
          (v6.8). The header pill above carries the live status text. */}
      <View style={styles.syncBarHost} pointerEvents="none">
        <SyncProgressBar />
      </View>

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
          <Icon name="search" size={18} color={searchFocused ? accent : colors.textSecondary} />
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
            onSubmitEditing={() => {
              if (query.trim()) {
                void recordSearchQuery(query);
              }
            }}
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

      {/* v6.5 — SUGGESTIONS (typing) / HASHTAG ROW (idle). Tapping a chip
          commits it as the query; both rows hide entirely from settings
          (البحث ← الاقتراحات / الهاشتاقات).
          v6.5.2 — the row keeps a compact FIXED-ish height: the old bare
          content container let `alignItems: stretch` (Yoga's default) blow
          the chips up into tall columns, and on font remounts the row could
          also collapse below the glyphs and clip them top & bottom.
          minHeight + centering pins a capsule row that neither stretches
          nor clips. */}
      {typingSuggestions.length > 0 || idleChips.length > 0 ? (
        <View style={styles.chipsHost}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipsScroll}
            contentContainerStyle={styles.chipsRow}
            keyboardShouldPersistTaps="handled"
          >
            {typingSuggestions.length > 0
              ? typingSuggestions.map((token) => (
                  <Pressable
                    key={`sug-${token}`}
                    style={[styles.chip, styles.chipSuggestion]}
                    onPress={() => {
                      setQuery(token);
                      void recordSearchQuery(token);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={strings.a11ySuggestionChip}
                  >
                    <Icon name="search" size={13} color={accent} />
                    <Text style={[styles.chipText, { color: accentInk(accent) }]} numberOfLines={1}>
                      {token}
                    </Text>
                  </Pressable>
                ))
              : idleChips.map((entry) => {
                  const isRecent = recentSet.has(normalizeSearchText(entry));
                  return (
                    <Pressable
                      key={`tag-${entry}`}
                      style={styles.chip}
                      onPress={() => {
                        setQuery(entry);
                        if (!isRecent) {
                          void recordSearchQuery(entry);
                        }
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={
                        isRecent ? strings.a11yRecentChip : strings.a11ySuggestionChip
                      }
                    >
                      <Icon
                        name={isRecent ? 'time-outline' : 'pricetag-outline'}
                        size={13}
                        color={colors.textSecondary}
                      />
                      <Text style={styles.chipText} numberOfLines={1}>
                        {entry}
                      </Text>
                    </Pressable>
                  );
                })}
          </ScrollView>
          {/* v6.8 — a horizontal fade at the LEFT edge (the far end of an
              RTL horizontal scroller) signals that the row keeps going;
              fully transparent when idle chips are absent. */}
          <LinearGradient
            colors={[colors.background, withAlpha(colors.background, 0)]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={styles.chipsFade}
            pointerEvents="none"
          />
        </View>
      ) : null}

      {searchResults ? (
        // v3.0 — the grid virtualizes itself; the pull-to-refresh control and
        // the keyboard-tap policy forward straight into its FlatList.
        // G-05 — the host View carries the ref useKeyboardLift measures, so
        // the grid gains exactly the keyboard's overlap as extra bottom
        // content while the search field holds focus.
        <View ref={resultsRef} style={styles.resultsFlex}>
          <Text
            style={[styles.resultsTitle, { paddingHorizontal: spacing.lg }]}
            accessibilityRole="header"
          >
            {strings.searchResults} ·{' '}
            {pluralizeCount(searchResults.length, strings.videosCountForms)}
          </Text>
          {searchResults.length === 0 ? (
            <Text style={styles.searchEmpty}>{strings.searchEmpty}</Text>
          ) : (
            <VideoGrid
              style={styles.gridFlex}
              videos={searchResults}
              commentCounts={commentCounts}
              onVideoPress={openVideoInItsFolder}
              contentContainerStyle={
                keyboardLift > 0
                  ? [styles.gridWrap, { paddingBottom: keyboardLift }]
                  : styles.gridWrap
              }
              refreshControl={refreshControl}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            />
          )}
        </View>
      ) : !hydrated ? (
        // v6.5.1 — Phase B still loading the library: a quiet loader instead
        // of a false "empty library" flash.
        <View style={styles.bootLoader}>
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      ) : isEmpty ? (
        <ScrollView contentContainerStyle={styles.emptyWrap} refreshControl={refreshControl}>
          <Text style={styles.emptyTitle}>{strings.emptyLibrary}</Text>
          <Text style={styles.emptyBody}>{strings.emptyLibraryHint}</Text>
          <Pressable
            style={styles.rescanButton}
            onPress={() => void rescan()}
            accessibilityRole="button"
          >
            <Text style={styles.rescanText}>{strings.rescan}</Text>
          </Pressable>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.gridWrap} refreshControl={refreshControl}>
          {/* v6.5 — «مجلداتي»: the user-created folder cards.
              Gated on the folder store's hydrate so the section never
              flashes during the background boot phase.
              v6.6 — THUMB-ZONE CREATE CARD: «مجلد جديد +» rides at the START
              of the row (dashed accent border), so creating a folder is a
              one-tap reach — the only entry to the flow since the header
              «+» retired (v6.8.1).
              v6.8.1 — COMPACT HORIZONTAL ROWS: each card is one ~56dp line
              (icon → name → count) in the SAME 2-column grid; they read as
              a quick-launch strip above the tall automatic FolderCards. */}
          {continueVideo ? (
            <ContinueCard
              video={continueVideo}
              onPress={() =>
                router.push(
                  `/feed/${continueVideo.folder_id ?? 'unsorted'}?startVideoId=${continueVideo.id}`,
                )
              }
            />
          ) : null}
          <View style={styles.filterRow}>
            {(
              [
                ['all', strings.filterAll],
                ['unseen', strings.filterUnseen],
                ['liked', strings.filterLiked],
              ] as const
            ).map(([key, label]) => (
              <Pressable
                key={key}
                style={[
                  styles.filterPill,
                  libFilter === key && { backgroundColor: accent, borderColor: accent },
                ]}
                onPress={() => setLibFilter(key)}
                accessibilityRole="button"
                accessibilityState={{ selected: libFilter === key }}
                accessibilityLabel={label}
              >
                <Text
                  style={[styles.filterPillText, libFilter === key && { color: colors.onAccent }]}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
          {userFoldersHydrated ? (
            <>
              <Text style={styles.myFoldersTitle}>{strings.myFoldersSection}</Text>
              <DragGrid
                style={styles.myFoldersGrid}
                cellStyle={styles.myFolderDragCell}
                ids={[CREATE_TILE_ID, ...userDragIds]}
                movable={(id) => id !== CREATE_TILE_ID}
                onReorder={persistUserOrder}
                renderCell={(id) => {
                  if (id === CREATE_TILE_ID) {
                    return (
                      <Pressable
                        style={({ pressed }) => [
                          styles.myFolderCard,
                          styles.myFolderCreateCard,
                          { borderColor: withAlpha(accent, pressed ? 0.55 : 0.45) },
                        ]}
                        onPress={() => setCreateSheetVisible(true)}
                        accessibilityRole="button"
                        accessibilityLabel={strings.a11yCreateFolder}
                      >
                        <IconChip name="add" size={18} side={34} tint={accent} />
                        <Text style={styles.myFolderName} numberOfLines={1}>
                          {strings.createFolderTitle}
                        </Text>
                      </Pressable>
                    );
                  }
                  const entry = userFolderCards.find((c) => c.folder.id === id);
                  if (!entry) {
                    return null;
                  }
                  const { folder, count } = entry;
                  return (
                    <View style={styles.myFolderCard}>
                      <Pressable
                        style={styles.myFolderOpen}
                        onPress={() => router.push(`/user-folder/${folder.id}`)}
                        accessibilityRole="button"
                        accessibilityLabel={`${folder.name} — ${pluralizeCount(count, strings.videosCountForms)}`}
                      >
                        <IconChip name={folder.icon as IconName} size={18} side={34} tint={accent} />
                        <Text style={styles.myFolderName} numberOfLines={1}>
                          {folder.name}
                        </Text>
                        <Text style={styles.myFolderCount} numberOfLines={1}>
                          {count}
                        </Text>
                      </Pressable>
                      {/* 8.2.0 — the ⋮ on his own folders too. */}
                      <Pressable
                        style={styles.myFolderMenu}
                        onPress={() => setUserRenameId(folder.id)}
                        hitSlop={10}
                        accessibilityRole="button"
                        accessibilityLabel={`${strings.renameFolder}: ${folder.name}`}
                      >
                        <Icon name="ellipsis-vertical" size={16} color={colors.textSecondary} />
                      </Pressable>
                    </View>
                  );
                }}
              />
            </>
          ) : null}

          <DragGrid
            style={styles.grid}
            cellStyle={styles.cell}
            ids={shownFolders.map((entry) => entry.id)}
            movable={(id) => deviceDragIds.includes(id)}
            onReorder={persistDeviceOrder}
            renderCell={(id) => {
              const entry = shownFolders.find((e) => e.id === id);
              if (!entry) {
                return null;
              }
              return (
                <FolderCard
                  title={entry.title}
                  counts={entry.counts}
                  variant={entry.variant}
                  countForms={entry.countForms}
                  previews={
                    entry.variant === 'folder' ? (previewsByFolder[entry.id] ?? []) : undefined
                  }
                  onMenuPress={
                    entry.variant === 'folder' ? () => setDeviceRenameId(entry.id) : null
                  }
                  onPress={() => {
                    if (entry.id === PSEUDO_LIKED) {
                      router.push('/feed/liked');
                    } else if (entry.id === 'vault-images') {
                      router.push('/vault/images');
                    } else if (entry.id === 'hidden') {
                      openHidden();
                    } else {
                      router.push(`/folder/${entry.id}`);
                    }
                  }}
                />
              );
            }}
          />
        </ScrollView>
      )}

      {/* Hidden-folder password gate (from useHiddenAccess). */}
      {hiddenPrompt}

      {/* 8.2.0 — the ⋮ rename, where he sees the folder. Device folders: name
          only (the icon is the album's). */}
      <FolderMetaSheet
        visible={deviceRenameFolder != null}
        title={strings.renameFolder}
        initialName={deviceRenameFolder?.title ?? ''}
        initialIcon="folder"
        showIconPicker={false}
        submitLabel={strings.confirm}
        onSubmit={(name) => {
          const target = deviceRenameFolder;
          if (!target) {
            return;
          }
          setDeviceRenameId(null);
          void useFolderOverridesStore
            .getState()
            .renameFolder(target.id, name)
            .then((ok) => showToast(ok ? strings.folderRenamedToast : strings.folderSaveFailed));
        }}
        onClose={() => setDeviceRenameId(null)}
      />

      {/* His own folders: name + icon, the same sheet the Settings screen used. */}
      <FolderMetaSheet
        visible={userRenameFolder != null}
        title={strings.renameFolder}
        initialName={userRenameFolder?.name ?? ''}
        initialIcon={userRenameFolder?.icon ?? 'folder'}
        submitLabel={strings.confirm}
        onSubmit={(name, icon) => {
          const target = userRenameFolder;
          if (!target) {
            return;
          }
          const unchanged = name.trim() === target.name.trim();
          if (!unchanged && isUserFolderNameTaken(name, userFolders, target.id)) {
            showToast(strings.folderNameTaken);
            return; // the sheet stays open so he can pick another name
          }
          setUserRenameId(null);
          void (async () => {
            const store = useUserFoldersStore.getState();
            const nameOk = await store.renameUserFolder(target.id, name);
            const iconOk = await store.setUserFolderIcon(target.id, icon);
            showToast(nameOk && iconOk ? strings.folderRenamedToast : strings.folderSaveFailed);
          })();
        }}
        onClose={() => setUserRenameId(null)}
      />

      {/* v6.5 — the create-folder flow (video picker → name + icon). */}
      <CreateFolderSheet
        visible={createSheetVisible}
        onClose={() => setCreateSheetVisible(false)}
      />
    </View>
  );
}

/** The «مجلد جديد» tile rides in the same grid but is never draggable. */
const CREATE_TILE_ID = '__create';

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
  filterRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  filterPill: {
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    minHeight: 40,
    justifyContent: 'center',
  },
  filterPillText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    includeFontPadding: false,
  },
  kicker: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    includeFontPadding: false,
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
    includeFontPadding: false,
  },
  /** v6.8 — FIXED-height host for the sync progress bar: the bar mounts
   *  only while scanning, but the reserved band never collapses, so the
   *  search field below cannot shift (the layout-shift complaint). */
  syncBarHost: {
    height: 10,
    marginHorizontal: spacing.lg,
    overflow: 'hidden',
  },
  /** v6.8 — the compact scanning pill in the header: appears BETWEEN the
   *  title block and the «+» (both pinned by space-between), so it never
   *  moves the create button and adds no vertical space of its own. */
  scanPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.elevated,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    maxWidth: 190,
  },
  scanPillText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    includeFontPadding: false,
  },
  /** v6.5.2 — the chips strip itself: compact (wrap_content ≥ 44dp),
   *  never allowed to grow into the content area below.
   *  v6.8 — wrapped in a HOST View so the left-edge fade can overlay it. */
  chipsHost: {
    minHeight: 44,
    flexGrow: 0,
    marginBottom: spacing.sm,
  },
  chipsScroll: {
    minHeight: 44,
    flexGrow: 0,
  },
  /** v6.8 — the left-edge fade (RTL's "more that way" end): 26dp of
   *  background-colored gradient over the strip's far edge. */
  chipsFade: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: 26,
  },
  /** v6.5 — the suggestion/hashtag chip row under the search bar.
   *  v6.5.2 — `alignItems: 'center'` replaces the stretch default (the
   *  tall-columns bug) and the fixed strip height guarantees the glyphs
   *  are never clipped top & bottom. */
  chipsRow: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.elevated,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    maxWidth: 200,
  },
  chipSuggestion: {
    borderColor: withAlpha(colors.accent, 0), // recolored inline by the accent
  },
  chipText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    // v6.8 — true vertical centering inside the capsule: the font's tall
    // default line box (≈1.87em) sat the glyph visibly off the 13dp icon;
    // a line height tied to the font size + no font padding centers both.
    // v6.8.2 — the pinned 15 became a RELATIVE 1.4× so the centering
    // holds at every size.
    lineHeight: fontSizes.xs * 1.4,
    includeFontPadding: false,
  },
  /** v6.5 — «مجلداتي» section title. */
  myFoldersTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xs,
    marginBottom: spacing.sm,
  },
  /** v6.8 — the «مجلداتي» section joined the folder grid: 2 columns, same
   *  gap rhythm, so the section fills the width instead of a half-empty
   *  horizontal carousel. */
  myFoldersGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  /** v6.6 — the thumb-zone «مجلد جديد +» card: same compact row silhouette
   *  as a user-folder card but a DASHED accent border — the universal
   *  "add" affordance. */
  myFolderCreateCard: {
    borderStyle: 'dashed',
    borderWidth: 1,
  },
  /** v6.8.1 — COMPACT HORIZONTAL ROW: one ~56dp line (icon → name → count)
   *  at the same 47.5% cell width as the cards below — a quick-launch
   *  strip instead of a second field of tall cards.
   *  v6.8.2 — height → minHeight + paddingVertical: the row grows with the
   *  selected family's line boxes instead of clipping the name. */
  /** 8.2.0 — the drag wrapper owns the width; the card fills it. */
  myFolderDragCell: {
    width: '47.5%',
    flexGrow: 1,
  },
  myFolderOpen: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  /** 8.2.0 — the ⋮ on his own folders (top-left, over the row). */
  myFolderMenu: {
    position: 'absolute',
    top: 2,
    left: 2,
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  myFolderCard: {
    width: '47.5%',
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 56,
    overflow: 'hidden',
  },
  myFolderName: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    includeFontPadding: false,
  },
  myFolderCount: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    includeFontPadding: false,
  },
  searchRow: {
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    // v6.8 — 48 → 44: a slimmer pill reclaims a row of vertical room so
    // the hashtag strip beneath it breathes (the compression complaint).
    minHeight: 44,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    paddingVertical: 0, // Android: vertically center inside the pill
    // v6.8.2 — explicit centering under every family's metrics.
    textAlignVertical: 'center',
    includeFontPadding: false,
    writingDirection: 'rtl',
  },
  resultsTitle: {
    alignSelf: 'flex-start',
    marginStart: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingVertical: 4,
    overflow: 'hidden',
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
  /** v6.5.1 — Phase-B loading state (the library hydrates after boot). */
  bootLoader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridWrap: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  /** G-05 — the search-results host: same flex slot the bare fragment had,
   *  but measurable (the keyboard lift needs a real View to measure). */
  resultsFlex: {
    flex: 1,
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
