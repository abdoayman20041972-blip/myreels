import { appAlert } from '@/ui/appDialog';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SortSheet, SORT_LABELS, FILTER_LABELS } from '@/features/folders/SortSheet';
import type { FolderSortMode } from '@/domain/advancedSort';
import { buildFolderGridOrder } from '@/domain/folderGridOrder';
import { loadFolderSort, saveFolderSort } from '@/data/folderSortRepo';
import { openDatabase } from '@/data/db';
import { getWatchTotals } from '@/data/videosRepo';
import { ensureVideoSizes } from '@/services/videoSizes';
import { VideoGrid } from '@/features/folders/VideoGrid';
import { SelectionBar, type SelectionAction } from '@/features/folders/SelectionBar';
import { useVideoSelection } from '@/features/folders/useVideoSelection';
import { guardBulkFailure } from '@/features/folders/bulkGuard';
import { CreateFolderSheet } from '@/features/folders/CreateFolderSheet';
import { partitionAppOnly, prioritizeSelectionIds } from '@/domain/videoSort';
import type { LibraryFilter } from '@/domain/libraryFilter';
import { isLibraryVisible } from '@/domain/visibility';
import { pluralizeCount } from '@/domain/arabicPlural';
import type { VideoRow } from '@/data/types';
import { PSEUDO_ENCRYPTED, useLibraryStore } from '@/state/libraryStore';
import { useFolderOverridesStore } from '@/state/folderOverridesStore';
import { folderDisplayName } from '@/domain/folderOverrides';
import { useDecoyStore } from '@/state/decoyStore';
import { stagePendingFeedQueue } from '@/state/pendingQueue';
import { useUiStore } from '@/state/uiStore';
import { deleteVideosCounted } from '@/services/videoDelete';
import { deleteToastText } from '@/domain/deleteToast';
import { deleteToastStrings } from '@/ui/deleteToastStrings';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';

/**
 * Folder detail (plan 6.4): header with name/counts + prominent play button
 * (starts the folder feed, unseen first), 3-column grid, segmented filter
 * الكل / غير مشاهد / المعجب بها.
 * Phase 5: sort chip cycling الأحدث ← الأقدم ← الاسم ← الأطول.
 *
 * v2.5 — MULTI-SELECT: a long-press starts selection mode (the pressed video
 * is pre-selected); taps then toggle checkmarks instead of opening the feed.
 * The bar at the bottom runs ONE operation on the whole batch, with gallery
 * originals removed through a SINGLE system dialog.
 *
 * v2.6 — app-only videos stay in their folder, so ONE folder can mix gallery
 * rows and marked rows: the bar is SELECTION-AWARE — "خاصة بالتطبيق" shows
 * while the batch still contains gallery rows, "للمكتبة" while it contains
 * app-only rows, hide/delete are always offered.
 *
 * v3.0 — PERFORMANCE: the grid virtualizes itself now (no outer ScrollView),
 * all grid handlers are useCallback-stable so a selection toggle re-renders
 * one cell, and the batch is capped at 20 (useVideoSelection), and the busy bar
 * shows live progress (n/20) fed by the store's onProgress callbacks.
 *
 * v6.3 — SEQUENTIAL PLAYBACK (request #2): tapping a cell (or the play
 * button) stages the GRID's exact order — filter + sort included — as the
 * feed queue, and the tapped video keeps its natural position: play #5 and
 * swiping down reaches #4, up reaches #6. "تحديد الكل" also got
 * section-aware priority (request #3): the batch fills from the section the
 * long-pressed video lives in first.
 */
export default function FolderDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const accent = useAccent();
  const params = useLocalSearchParams<{ id: string }>();
  const folderId = params.id ?? '';

  const videos = useLibraryStore((s) => s.videos);
  const folders = useLibraryStore((s) => s.folders);
  const commentCounts = useLibraryStore((s) => s.commentCounts);
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [sort, setSort] = useState<FolderSortMode>('newest');
  const [sortSheet, setSortSheet] = useState(false);
  const [watchTotals, setWatchTotals] = useState<ReadonlyMap<string, number>>(new Map());
  // A fresh seed on every open: «عشوائي» reshuffles each time the folder opens.
  const [shuffleSeed] = useState(() => Math.floor(Math.random() * 2 ** 31));
  useEffect(() => {
    let alive = true;
    void loadFolderSort(folderId).then((m) => {
      if (alive) {
        setSort(m);
      }
    });
    return () => {
      alive = false;
    };
  }, [folderId]);
  useEffect(() => {
    if (sort === 'largest' || sort === 'smallest') {
      void ensureVideoSizes();
    }
    if (sort === 'mostPlayed') {
      void openDatabase()
        .then((db) => getWatchTotals(db))
        .then((m) => setWatchTotals(m))
        .catch(() => {});
    }
  }, [sort]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);
  // v6.5 — «مجلد جديد» from the current selection (straight to name+icon).
  const [createFolderVisible, setCreateFolderVisible] = useState(false);
  const showToast = useUiStore((s) => s.showToast);
  const selection = useVideoSelection();

  const folder = folders.get(folderId);
  // 8.2.0 — the user's folder name, when he renamed this device folder.
  const folderNames = useFolderOverridesStore((s) => s.names);

  // v5.6 — ONE pass over the library builds the visible list AND the
  // header counts (the screen used to scan every video twice).
  const { folderVideos, counts } = useMemo(() => {
    const list: VideoRow[] = [];
    let total = 0;
    let unseen = 0;
    for (const v of videos.values()) {
      const inFolder =
        folderId === PSEUDO_ENCRYPTED ? v.is_encrypted === 1 : v.folder_id === folderId;
      if (!inFolder || !isLibraryVisible(v)) {
        continue;
      }
      total += 1;
      if (v.is_seen === 0) {
        unseen += 1;
      }
      list.push(v);
    }
    return {
      // 8.2.1 — ONE order for both consumers (domain/folderGridOrder): filter,
      // sort, then the «خاص بالتطبيق» section last. That is what the grid
      // RENDERS, so it is what the feed must PLAY: before this, the grid
      // partitioned the list for display while the feed was staged from the
      // flat list, and the two orders disagreed in any mixed folder.
      folderVideos: buildFolderGridOrder(list, filter, sort, {
        watchTotals,
        seed: shuffleSeed,
      }),
      counts: { total, unseen },
    };
  }, [videos, folderId, filter, sort, watchTotals, shuffleSeed]);

  const title =
    folderId === PSEUDO_ENCRYPTED
      ? strings.encryptedFolder
      : folder
        ? folderDisplayName(folder.id, folder.display_name, folderNames)
        : strings.unsorted;

  // ---- v2.5 bulk operations ----

  // The selection set only ever contains ids from THIS screen, and the cap
  // keeps it at 20 — so reading it directly is both correct and O(batch).
  const selectedIds = useMemo(() => Array.from(selection.selected), [selection.selected]);

  // v3.0 — toast once when the 20-cap rejects a tap.
  useEffect(() => {
    if (selection.limitReached) {
      showToast(strings.selectionLimitToast.replace('%1', String(selection.maxCount)));
      selection.clearLimitReached();
    }
  }, [selection, selection.limitReached, selection.clearLimitReached, showToast]);

  const confirmBulkMove = useCallback(
    (
      titleKey: string,
      body: string,
      run: (onProgress: (done: number, total: number) => void) => Promise<{
        moved: number;
        denied: boolean;
        failed: number;
        noPermission: boolean;
        survivors: number;
      }>,
      onDone: (outcome: {
        moved: number;
        denied: boolean;
        failed: number;
        noPermission: boolean;
        survivors: number;
      }) => void,
    ) => {
      appAlert(titleKey, `${body}\n\n${strings.bulkSystemDialogNote}`, [
        { text: strings.cancel, style: 'cancel' },
        {
          text: strings.ok,
          onPress: () => {
            setBulkBusy(true);
            setBulkProgress(null);
            // M7 (review) — the busy bar used to be cleared only in .then: a
            // move that REJECTED (an openDatabase outage, a repo throw) left
            // «تجهيز…» up and the screen frozen until the app restarted.
            // Same last link as delete/restore on this screen.
            void run((done, total) => setBulkProgress({ done, total }))
              .then((outcome) => {
                setBulkBusy(false);
                setBulkProgress(null);
                selection.exit();
                onDone(outcome);
              })
              .catch(
                guardBulkFailure('move', () => {
                  setBulkBusy(false);
                  setBulkProgress(null);
                  selection.exit();
                  showToast(strings.bulkFailedToast);
                }),
              );
          },
        },
      ]);
    },
    [selection, showToast],
  );

  const bulkMakeAppOnly = useCallback(() => {
    const n = selectedIds.length;
    confirmBulkMove(
      strings.bulkAppOnlyTitle,
      // v6.8.1 — the guidance note retired: the dialog keeps the counted
      // batch (what the user is about to act on) + the OK/Cancel pair.
      pluralizeCount(n, strings.videosCountForms),
      (onProgress) => useLibraryStore.getState().markVideosAppOnlyBulk(selectedIds, onProgress),
      (outcome) => {
        if (outcome.survivors > 0) {
          // 8.2.2 — an original survived: the move happened, the delete did
          // not, and saying «تم النقل» alone was the lie he caught.
          showToast(strings.bulkMovedSurvivorsToast.replace('%1', String(outcome.survivors)));
        } else if (outcome.moved > 0 && outcome.failed === 0 && !outcome.denied && !outcome.noPermission) {
          showToast(`${strings.bulkMovedToast} (${outcome.moved})`);
        } else if (outcome.moved > 0) {
          showToast(strings.bulkMovedPartialToast);
        } else if (outcome.denied) {
          showToast(strings.bulkDeniedToast);
        } else if (outcome.noPermission) {
          showToast(strings.bulkNoPermissionToast);
        } else {
          showToast(strings.bulkFailedToast);
        }
      },
    );
  }, [selectedIds, confirmBulkMove, showToast]);

  const bulkToHidden = useCallback(() => {
    const n = selectedIds.length;
    confirmBulkMove(
      strings.bulkMoveHiddenTitle,
      pluralizeCount(n, strings.videosCountForms),
      (onProgress) => useLibraryStore.getState().hideVideosBulk(selectedIds, onProgress),
      (outcome) => {
        if (outcome.moved > 0 && outcome.failed === 0 && !outcome.denied && !outcome.noPermission) {
          showToast(`${strings.bulkMovedToast} (${outcome.moved})`);
        } else if (outcome.moved > 0) {
          showToast(strings.bulkMovedPartialToast);
        } else if (outcome.denied) {
          showToast(strings.bulkDeniedToast);
        } else if (outcome.noPermission) {
          showToast(strings.bulkNoPermissionToast);
        } else {
          showToast(strings.bulkFailedToast);
        }
      },
    );
  }, [selectedIds, confirmBulkMove, showToast]);

  const bulkRestore = useCallback(() => {
    const n = selectedIds.length;
    appAlert(strings.bulkRestoreTitle, pluralizeCount(n, strings.videosCountForms), [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.ok,
        onPress: () => {
          setBulkBusy(true);
          setBulkProgress(null);
          void useLibraryStore
            .getState()
            .restoreToLibraryBulk(selectedIds, (done, total) => setBulkProgress({ done, total }))
            .then((outcome) => {
              setBulkBusy(false);
              setBulkProgress(null);
              selection.exit();
              if (outcome.noPermission) {
                showToast(strings.bulkNoPermissionToast);
              } else if (outcome.failed > 0) {
                showToast(strings.bulkRestoreFailedToast);
              } else {
                showToast(`${strings.bulkRestoreDoneToast} (${outcome.ok})`);
              }
            })
            .catch(
              guardBulkFailure('restore', () => {
                setBulkBusy(false);
                setBulkProgress(null);
                selection.exit();
                showToast(strings.bulkFailedToast);
              }),
            );
        },
      },
    ]);
  }, [selectedIds, selection, showToast]);

  const bulkDelete = useCallback(() => {
    const n = selectedIds.length;
    appAlert(strings.bulkDeleteTitle, pluralizeCount(n, strings.videosCountForms), [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.delete,
        style: 'destructive',
        onPress: () => {
          setBulkBusy(true);
          setBulkProgress(null);
          void deleteVideosCounted(selectedIds, (done, total) =>
            setBulkProgress({ done, total }),
          )
            .then((result) => {
              setBulkBusy(false);
              setBulkProgress(null);
              selection.exit();
              showToast(deleteToastText(result, deleteToastStrings));
            })
            .catch(
              guardBulkFailure('delete', () => {
                setBulkBusy(false);
                setBulkProgress(null);
                selection.exit();
                showToast(strings.bulkFailedToast);
              }),
            );
        },
      },
    ]);
  }, [selectedIds, selection, showToast]);

  const decoyActive = useDecoyStore((s) => s.active);
  const selectionActions = useMemo<SelectionAction[]>(() => {
    // v2.6: one folder mixes gallery rows and app-only rows — offer each
    // action only while the batch can still use it. v3.0: O(batch) lookups
    // against the videos Map (the batch is capped at 20).
    const hasGalleryRow = selectedIds.some((id) => {
      const v = videos.get(id);
      return v != null && v.storage === 'gallery';
    });
    const hasAppOnlyRow = selectedIds.some((id) => {
      const v = videos.get(id);
      return v != null && v.is_private === 1;
    });
    const actions: SelectionAction[] = [];
    // v6.5 — «مجلد جديد» first: turns the selected batch into a user
    // folder (the sheet opens at the name step with these videos in).
    actions.push({
      key: 'newFolder',
      label: strings.newFolderFromSelection,
      icon: 'folder-open-outline',
      onPress: () => setCreateFolderVisible(true),
    });
    if (hasGalleryRow && !decoyActive) {
      actions.push({
        key: 'appOnly',
        label: strings.bulkToAppOnly,
        icon: 'shield-checkmark-outline',
        onPress: bulkMakeAppOnly,
      });
    }
    if (hasAppOnlyRow) {
      actions.push({
        key: 'restore',
        label: strings.bulkRestore,
        icon: 'arrow-undo-outline',
        onPress: bulkRestore,
      });
    }
    // A decoy session must not see (or run) the hidden-folder bulk action.
    if (!decoyActive) {
      actions.push({
        key: 'hidden',
        label: strings.bulkToHidden,
        icon: 'lock-closed-outline',
        onPress: bulkToHidden,
      });
    }
    actions.push({
      key: 'delete',
      label: strings.bulkDelete,
      icon: 'trash-outline',
      destructive: true,
      onPress: bulkDelete,
    });
    return actions;
  }, [selectedIds, videos, decoyActive, bulkMakeAppOnly, bulkRestore, bulkToHidden, bulkDelete]);

  // G-03 (phase-5 audit) — "everything selected" must respect the 20-cap:
  // the batch can never hold more than maxCount, so comparing against the
  // folder's TOTAL length left the button stuck on «تحديد الكل» in folders
  // with more than 20 videos (a re-tap just re-filled the batch). Folders
  // with ≤ 20 videos keep the exact previous behavior.
  const maxSelectable = Math.min(folderVideos.length, selection.maxCount);
  const allSelected = selection.active && maxSelectable > 0 && selectedIds.length >= maxSelectable;

  // v5.6 — the first hardware back during multi-select EXITS the selection
  // instead of popping the whole screen and silently losing it.
  useEffect(() => {
    if (!selection.active) {
      return undefined;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      selection.exit();
      return true;
    });
    return () => sub.remove();
  }, [selection, selection.active, selection.exit]);

  // v3.0 — stable grid handlers: identity changes only when the MODE flips,
  // so a checkmark toggle re-renders exactly one memoized cell.
  // v6.3 — a press stages the GRID order (folderVideos = filter + sort) as
  // the feed queue; the tapped video keeps its own slot, so its grid
  // neighbors are its swipe neighbors.
  const handleVideoPress = useCallback(
    (videoId: string) => {
      stagePendingFeedQueue(folderVideos.map((v) => v.id));
      router.push(`/feed/${folderId}?startVideoId=${videoId}`);
    },
    [router, folderId, folderVideos],
  );
  const handleVideoLongPress = useCallback(
    (videoId: string) => {
      // Enter selection ONCE; a long-press while already selecting must
      // not reset the user's current selection.
      if (!selection.active) {
        selection.enter(videoId);
      }
    },
    [selection],
  );

  // v6.3 — "تحديد الكل" with section priority (request #3): the anchor's own
  // section (خاص بالتطبيق vs عادية) fills the 20-slot batch first, starting
  // with the anchor itself; the other section only fills what's left.
  const selectAllInGrid = useCallback(() => {
    const anchorId = selection.anchorId ?? selectedIds[0] ?? null;
    const { regular, appOnly } = partitionAppOnly(folderVideos);
    selection.selectAll(
      prioritizeSelectionIds(
        regular.map((v) => v.id),
        appOnly.map((v) => v.id),
        anchorId,
      ),
    );
  }, [selection, selectedIds, folderVideos]);

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
      {selection.active ? (
        /* ---- v2.5 selection header ---- */
        <View style={styles.headerRow}>
          <Pressable
            onPress={selection.exit}
            style={styles.backButton}
            hitSlop={10}
            accessibilityLabel={strings.exitSelection}
          >
            <Icon name="close" size={26} color={colors.text} />
          </Pressable>
          <View style={styles.headerInfo}>
            {/* 8.2.0 — the count carries the cap on ONE line («١ محدد من ٢٠»),
                read from the user's own setting (selection.maxCount), never a
                literal. The subtitle drops its «الحد %1 فيديو في المرة» line:
                the same number twice in one header read as a glitch. */}
            <Text style={styles.title} numberOfLines={1}>
              {strings.selectionCountOfCap
                .replace('%1', String(selection.count))
                .replace('%2', String(selection.maxCount))}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1} ellipsizeMode="middle">
              {title}
            </Text>
          </View>
          <Pressable
            style={[styles.selectToggle, { borderColor: accent }]}
            onPress={() => (allSelected ? selection.selectAll([]) : selectAllInGrid())}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={allSelected ? strings.clearSelection : strings.selectAll}
          >
            <Icon
              name={allSelected ? 'remove-circle-outline' : 'checkmark-circle-outline'}
              size={18}
              color={accent}
            />
            {/* 8.2.0 — the label takes the THEME's text colour. It used to be
                painted with the "ink on the signature colour" black, but this
                pill is transparent with only an accent BORDER, so in dark mode
                black sat on a near-black page: «تحديد الكل» was invisible. */}
            <Text style={styles.selectToggleText} numberOfLines={1} ellipsizeMode="tail">
              {allSelected ? strings.clearSelection : strings.selectAll}
            </Text>
          </Pressable>
        </View>
      ) : (
        /* ---- normal header ---- */
        <View style={styles.headerRow}>
          <Pressable
            onPress={() => router.back()}
            style={styles.backButton}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={strings.back}
          >
            {/* v6.6 — RTL back chevron points RIGHT (›). */}
            <Icon name="chevron-forward" size={28} color={colors.text} />
          </Pressable>
          <View style={styles.headerInfo}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1} ellipsizeMode="middle">
              {pluralizeCount(counts.total, strings.videosCountForms)} · {counts.unseen}{' '}
              {strings.unseenCount}
            </Text>
          </View>
          <Pressable
            style={styles.playButton}
            onPress={() => {
              // v6.3 — the play button follows the GRID order too (filter +
              // sort as displayed), starting from the first cell.
              stagePendingFeedQueue(folderVideos.map((v) => v.id));
              router.push(`/feed/${folderId}`);
            }}
            accessibilityRole="button"
            accessibilityLabel={strings.play}
          >
            <Icon name="play" size={18} color={accent} />
            <Text style={styles.playText} numberOfLines={1} ellipsizeMode="tail">
              {strings.play}
            </Text>
          </Pressable>
        </View>
      )}

      {/* 8.2.0 — ONE chip above the grid. The three filter chips that used to
          sit beside it are gone: they live in the sheet this chip opens, with
          the sort modes, so both are picked from one place. The chip's label is
          the live state — the mode, plus the filter whenever it is not «الكل». */}
      {!selection.active ? (
        <View style={styles.sortRow}>
          <Pressable
            testID="sort-chip"
            style={[styles.chip, styles.sortChip]}
            onPress={() => setSortSheet(true)}
            accessibilityRole="button"
            accessibilityLabel={strings.a11ySortAndFilterButton}
          >
            <Icon name="swap-vertical" size={14} color={colors.textSecondary} />
            <Text style={styles.chipText} numberOfLines={1}>
              {filter === 'all'
                ? SORT_LABELS[sort]
                : `${SORT_LABELS[sort]} · ${FILTER_LABELS[filter]}`}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* v3.0 — the grid virtualizes itself (FlatList inside); no outer
          ScrollView anymore, so 10,000 videos cost like 30. */}
      {folderVideos.length === 0 ? (
        /* 8.2.1 — an empty FILTER is not an empty folder. Saying «this folder
           has no videos» while a filter is on was the lie he hit: the folder is
           full, the filter matched nothing. */
        <Text style={styles.empty}>
          {filter === 'all' ? strings.emptyFolder : strings.emptyFilterGrid}
        </Text>
      ) : (
        <VideoGrid
          style={styles.gridFlex}
          videos={folderVideos}
          commentCounts={commentCounts}
          onVideoPress={handleVideoPress}
          onVideoLongPress={handleVideoLongPress}
          selection={selection.active ? selection : null}
          // v5.6 — while the selection/busy bar overlays the bottom, extra
          // padding keeps the LAST row reachable above it.
          contentContainerStyle={
            selection.active || bulkBusy
              ? [styles.gridWrap, styles.gridWrapClearance]
              : styles.gridWrap
          }
          separateAppOnly
        />
      )}

      <SortSheet
        visible={sortSheet}
        current={sort}
        filter={filter}
        onSelect={(mode) => {
          setSort(mode);
          setSortSheet(false);
          void saveFolderSort(folderId, mode);
        }}
        // A filter tap keeps the sheet open: the order is usually the next
        // thing he sets, and the grid behind the sheet is not visible anyway.
        onFilter={setFilter}
        onClose={() => setSortSheet(false)}
      />

      {/* v2.5 — bottom bulk-action bar (only while selecting). */}
      {selection.active && selection.count > 0 && !bulkBusy ? (
        <SelectionBar actions={selectionActions} />
      ) : null}
      {bulkBusy ? (
        <View style={styles.busyBar} pointerEvents="auto">
          <ActivityIndicator size="small" color={colors.textSecondary} />
          <Text style={styles.busyText}>
            {bulkProgress
              ? `${strings.preparing} — ${bulkProgress.done} / ${bulkProgress.total}`
              : strings.preparing}
          </Text>
        </View>
      ) : null}

      {/* v6.5 — create a user folder from the current selection. */}
      <CreateFolderSheet
        visible={createFolderVisible}
        preselectedIds={selectedIds}
        startAtNameStep
        onClose={() => {
          setCreateFolderVisible(false);
          selection.exit();
        }}
      />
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
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  backButton: {
    width: hitTarget,
    height: hitTarget,
    // v6.8.2 — marginLeft → marginStart (direction-correct optical nudge).
    marginStart: -spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerInfo: {
    flex: 1,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
    includeFontPadding: false,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
  },
  playButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.text,
    paddingHorizontal: spacing.xl,
    minHeight: 48,
    justifyContent: 'center',
  },
  playText: {
    color: colors.onInk,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
    // 8.2.0 — one line, shrinks before it can push the row off-screen.
    flexShrink: 1,
    includeFontPadding: false,
    lineHeight: 20,
  },
  selectToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    minHeight: 40,
    justifyContent: 'center',
    // 8.2.0 — the pill keeps its size but can never be drawn past the screen
    // edge: it is the LAST child of the header row, so in RTL an overflowing
    // row clipped its left edge and cut the label.
    flexShrink: 0,
    // 8.2.0 — a little more room than the old 46%: «تحديد الكل» and
    // «إلغاء التحديد» both need to fit on one line at large font scales.
    maxWidth: '54%',
  },
  selectToggleText: {
    // 8.2.0 — the theme's primary text colour (soft white in dark, ink in
    // light). The pill has NO fill, only an accent border, so this is the only
    // colour that reads in both themes.
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    // 8.2.0 — one line that shortens with an ellipsis instead of being cut.
    // NO forced line box and NO includeFontPadding:false here. The fixed
    // 18 dp box was shorter than the font's own ascent+descent, so the hamza
    // and the descenders of «إلغاء التحديد» were drawn outside it and clipped
    // — at larger font scales the box never grew with the text. The font's
    // own metrics now set the box, in both states of the pill.
    flexShrink: 1,
  },
  // 8.2.0 — one row, one chip (the filter chips moved into the sort sheet).
  sortRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  chip: {
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    minHeight: 40,
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  sortChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    // A long state («الأكثر تشغيلًا · المعجب بها») shortens instead of pushing
    // past the screen edge.
    flexShrink: 1,
  },
  chipText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    flexShrink: 1,
  },
  gridWrap: {
    padding: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  /** v5.6 — clearance above the selection/busy bar (~96dp tall). */
  gridWrapClearance: {
    paddingBottom: 140,
  },
  gridFlex: {
    flex: 1,
  },
  empty: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    textAlign: 'center',
    marginTop: spacing.xxl,
  },
  busyBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.elevated,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
  busyText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
});
