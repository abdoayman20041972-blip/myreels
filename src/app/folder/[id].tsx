import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VideoGrid } from '@/features/folders/VideoGrid';
import { SelectionBar, type SelectionAction } from '@/features/folders/SelectionBar';
import { useVideoSelection } from '@/features/folders/useVideoSelection';
import { nextSortMode, sortVideos, type SortMode } from '@/domain/videoSort';
import { PRIVATE_FOLDER_ID } from '@/domain/folderMapping';
import { isLibraryVisible } from '@/domain/visibility';
import type { VideoRow } from '@/data/types';
import { useLibraryStore } from '@/state/libraryStore';
import { useUiStore } from '@/state/uiStore';
import { deleteVideosFromDevice } from '@/services/videoDelete';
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
 * The bar at the bottom runs ONE operation on the whole batch:
 * - normal folders (incl. التنزيلات): نقل للخاصة / نقل للمخفي / حذف
 * - «الفيديوهات الخاصة»: إرجاع للمكتبة / نقل للمخفي / حذف
 * Gallery originals are removed with a SINGLE system dialog for the batch.
 */
type Filter = 'all' | 'unseen' | 'liked';

const SORT_LABELS: Record<SortMode, string> = {
  newest: strings.sortNewest,
  oldest: strings.sortOldest,
  name: strings.sortName,
  duration: strings.sortDuration,
};

export default function FolderDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const accent = useAccent();
  const params = useLocalSearchParams<{ id: string }>();
  const folderId = params.id ?? '';

  const videos = useLibraryStore((s) => s.videos);
  const folders = useLibraryStore((s) => s.folders);
  const commentCounts = useLibraryStore((s) => s.commentCounts);
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<SortMode>('newest');
  const [bulkBusy, setBulkBusy] = useState(false);
  const showToast = useUiStore((s) => s.showToast);
  const selection = useVideoSelection();

  const folder = folders.get(folderId);
  const isPrivateFolder = folderId === PRIVATE_FOLDER_ID;

  const folderVideos = useMemo(() => {
    const list: VideoRow[] = [];
    for (const v of videos.values()) {
      if (v.folder_id === folderId && isLibraryVisible(v)) {
        list.push(v);
      }
    }
    let filtered: VideoRow[] = list;
    if (filter === 'unseen') {
      filtered = list.filter((v) => v.is_seen === 0);
    } else if (filter === 'liked') {
      filtered = list.filter((v) => v.liked === 1);
    }
    return sortVideos(filtered, sort);
  }, [videos, folderId, filter, sort]);

  const counts = useMemo(() => {
    let total = 0;
    let unseen = 0;
    for (const v of videos.values()) {
      if (v.folder_id === folderId && isLibraryVisible(v)) {
        total += 1;
        if (v.is_seen === 0) {
          unseen += 1;
        }
      }
    }
    return { total, unseen };
  }, [videos, folderId]);

  const title = folder?.display_name ?? strings.unsorted;

  // ---- v2.5 bulk operations ----

  const selectedIds = useMemo(
    () => folderVideos.filter((v) => selection.isSelected(v.id)).map((v) => v.id),
    [folderVideos, selection],
  );

  const confirmBulkMove = (
    titleKey: string,
    body: string,
    run: () => Promise<{ moved: number; denied: boolean; failed: number; noPermission: boolean }>,
  ) => {
    Alert.alert(titleKey, `${body}\n\n${strings.bulkSystemDialogNote}`, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.ok,
        onPress: () => {
          setBulkBusy(true);
          void run().then((outcome) => {
            setBulkBusy(false);
            selection.exit();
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
          });
        },
      },
    ]);
  };

  const bulkToPrivate = () => {
    const n = selectedIds.length;
    confirmBulkMove(
      strings.bulkMovePrivateTitle,
      `${n} ${strings.videosCount} — ${strings.privateFolderNote}`,
      () => useLibraryStore.getState().moveVideosToPrivateBulk(selectedIds),
    );
  };

  const bulkToHidden = () => {
    const n = selectedIds.length;
    confirmBulkMove(
      strings.bulkMoveHiddenTitle,
      `${n} ${strings.videosCount} — ${strings.moveToHidden}: ${strings.hiddenNote}`,
      () => useLibraryStore.getState().hideVideosBulk(selectedIds),
    );
  };

  const bulkRestore = () => {
    const n = selectedIds.length;
    Alert.alert(
      strings.bulkRestoreTitle,
      `${n} ${strings.videosCount}`,
      [
        { text: strings.cancel, style: 'cancel' },
        {
          text: strings.ok,
          onPress: () => {
            setBulkBusy(true);
            void useLibraryStore.getState().restoreToLibraryBulk(selectedIds).then((outcome) => {
              setBulkBusy(false);
              selection.exit();
              if (outcome.noPermission) {
                showToast(strings.bulkNoPermissionToast);
              } else if (outcome.failed > 0) {
                showToast(strings.bulkRestoreFailedToast);
              } else {
                showToast(`${strings.bulkRestoreDoneToast} (${outcome.ok})`);
              }
            });
          },
        },
      ],
    );
  };

  const bulkDelete = () => {
    const n = selectedIds.length;
    Alert.alert(strings.bulkDeleteTitle, `${n} ${strings.videosCount}`, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.delete,
        style: 'destructive',
        onPress: () => {
          setBulkBusy(true);
          void deleteVideosFromDevice(selectedIds).then((outcome) => {
            setBulkBusy(false);
            selection.exit();
            if (outcome === 'ok') {
              showToast(`${strings.deleteDoneToast} (${n})`);
            } else if (outcome === 'denied') {
              showToast(strings.deleteDeniedToast);
            } else {
              showToast(strings.deleteFailedToast);
            }
          });
        },
      },
    ]);
  };

  const selectionActions = useMemo<SelectionAction[]>(() => {
    if (isPrivateFolder) {
      return [
        { key: 'restore', label: strings.bulkRestore, icon: 'arrow-undo-outline', onPress: bulkRestore },
        { key: 'hidden', label: strings.bulkToHidden, icon: 'lock-closed-outline', onPress: bulkToHidden },
        { key: 'delete', label: strings.bulkDelete, icon: 'trash-outline', destructive: true, onPress: bulkDelete },
      ];
    }
    return [
      { key: 'private', label: strings.bulkToPrivate, icon: 'shield-checkmark-outline', onPress: bulkToPrivate },
      { key: 'hidden', label: strings.bulkToHidden, icon: 'lock-closed-outline', onPress: bulkToHidden },
      { key: 'delete', label: strings.bulkDelete, icon: 'trash-outline', destructive: true, onPress: bulkDelete },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPrivateFolder, selectedIds]);

  const allSelected = selection.active && selectedIds.length === folderVideos.length;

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
            <Text style={styles.title} numberOfLines={1}>
              {selection.count} {strings.selectedCountLabel}
            </Text>
            <Text style={styles.subtitle}>{title}</Text>
          </View>
          <Pressable
            style={[styles.selectToggle, { borderColor: accent }]}
            onPress={() =>
              allSelected
                ? selection.selectAll([])
                : selection.selectAll(folderVideos.map((v) => v.id))
            }
            accessibilityLabel={allSelected ? strings.clearSelection : strings.selectAll}
          >
            <Icon
              name={allSelected ? 'remove-circle-outline' : 'checkmark-circle-outline'}
              size={18}
              color={accent}
            />
            <Text style={[styles.selectToggleText, { color: accent }]}>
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
            accessibilityLabel={strings.back}
          >
            <Icon name="chevron-back" size={28} color={colors.text} />
          </Pressable>
          <View style={styles.headerInfo}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            <Text style={styles.subtitle}>
              {counts.total} {strings.videosCount} · {counts.unseen} {strings.unseenCount}
            </Text>
          </View>
          <Pressable
            style={[styles.playButton, { backgroundColor: accent }]}
            onPress={() => router.push(`/feed/${folderId}`)}
            accessibilityLabel={strings.play}
          >
            <Icon name="play" size={18} color={colors.text} />
            <Text style={styles.playText}>{strings.play}</Text>
          </Pressable>
        </View>
      )}

      {isPrivateFolder && !selection.active ? (
        <Text style={styles.folderNote}>{strings.privateFolderNote}</Text>
      ) : null}

      {!selection.active ? (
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
              style={[styles.filterChip, filter === key && styles.filterChipActive, filter === key && { borderColor: accent }]}
              onPress={() => setFilter(key)}
              accessibilityLabel={label}
            >
              <Text
                style={[styles.filterText, filter === key && styles.filterTextActive]}
              >
                {label}
              </Text>
            </Pressable>
          ))}
          {/* Phase 5 — sort chip: one tap cycles to the next mode. */}
          <Pressable
            style={[styles.filterChip, styles.sortChip]}
            onPress={() => setSort((mode) => nextSortMode(mode))}
            accessibilityLabel={strings.a11ySortButton}
          >
            <Icon name="swap-vertical" size={14} color={colors.textSecondary} />
            <Text style={styles.filterText}>{SORT_LABELS[sort]}</Text>
          </Pressable>
        </View>
      ) : null}

      <ScrollView contentContainerStyle={styles.gridWrap}>
        {folderVideos.length === 0 ? (
          <Text style={styles.empty}>{strings.emptyFolder}</Text>
        ) : (
          <VideoGrid
            videos={folderVideos}
            commentCounts={commentCounts}
            onVideoPress={(videoId) => router.push(`/feed/${folderId}?startVideoId=${videoId}`)}
            onVideoLongPress={(videoId) => {
              // Enter selection ONCE; a long-press while already selecting must
              // not reset the user's current selection.
              if (!selection.active) {
                selection.enter(videoId);
              }
            }}
            selection={selection.active ? selection : null}
          />
        )}
      </ScrollView>

      {/* v2.5 — bottom bulk-action bar (only while selecting). */}
      {selection.active && selection.count > 0 && !bulkBusy ? (
        <SelectionBar actions={selectionActions} />
      ) : null}
      {bulkBusy ? (
        <View style={styles.busyBar} pointerEvents="auto">
          <Text style={styles.busyText}>{strings.preparing}</Text>
        </View>
      ) : null}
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
    marginLeft: -spacing.md, // visually align the glyph, keep the 48dp target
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
    borderRadius: radius.card,
    paddingHorizontal: spacing.xl,
    minHeight: 48,
    justifyContent: 'center',
  },
  playText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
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
  },
  selectToggleText: {
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
  folderNote: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  filterChip: {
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
  },
  filterChipActive: {
    backgroundColor: colors.elevated,
  },
  filterText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
  filterTextActive: {
    color: colors.text,
  },
  gridWrap: {
    padding: spacing.sm,
    paddingBottom: spacing.xxl,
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
    paddingVertical: spacing.lg,
    alignItems: 'center',
  },
  busyText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
});
