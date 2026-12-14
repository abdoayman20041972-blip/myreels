import { appAlert } from '@/ui/appDialog';
import { appendErrorLog } from '@/ui/errorLog';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VideoGrid } from '@/features/folders/VideoGrid';
import { SelectionBar, type SelectionAction } from '@/features/folders/SelectionBar';
import { useVideoSelection } from '@/features/folders/useVideoSelection';
import { guardBulkFailure } from '@/features/folders/bulkGuard';
import { AddVideosToFolderSheet } from '@/features/folders/AddVideosToFolderSheet';
import { FolderMetaSheet } from '@/features/folders/FolderMetaSheet';
import { usableFolderVideoIds } from '@/domain/userFolders';
import { isLibraryVisible } from '@/domain/visibility';
import { pluralizeCount } from '@/domain/arabicPlural';
import { useLibraryStore } from '@/state/libraryStore';
import { useUserFoldersStore, useVisibleUserFolders } from '@/state/userFoldersStore';
import { stagePendingFeedQueue } from '@/state/pendingQueue';
import { useUiStore } from '@/state/uiStore';
import { deleteVideosCounted } from '@/services/videoDelete';
import { deleteToastText } from '@/domain/deleteToast';
import { deleteToastStrings } from '@/ui/deleteToastStrings';
import { Icon, type IconName } from '@/ui/Icon';
import { IconChip } from '@/ui/IconChip';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, hitTarget, radius, spacing, withAlpha } from '@/ui/theme';
import type { VideoRow } from '@/data/types';

/**
 * v6.5 — USER FOLDER detail («مجلداتي»): the ordered playlist grid.
 *
 * - playback stages the folder's OWN order (add order) exactly like search
 *   results and folder grids do since v6.3 — sequential, one swipe to the
 *   next member (the feed route still targets each video's REAL folder, so
 *   a remount without the staged queue degrades gracefully),
 * - multi-select with «إزالة من المجلد» (removes membership only — the
 *   videos themselves stay untouched in the library) plus delete,
 * - «إضافة فيديوهات» reopens the full picker in ADD-to-this-folder mode,
 * - rename / change icon / delete folder from the header buttons.
 */
export default function UserFolderScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const accent = useAccent();
  const params = useLocalSearchParams<{ id: string }>();
  const folderId = params.id ?? '';

  const videos = useLibraryStore((s) => s.videos);
  const commentCounts = useLibraryStore((s) => s.commentCounts);
  // A real folder is invisible (not found) in a decoy session, and vice versa.
  const visibleFolders = useVisibleUserFolders();
  const folder = visibleFolders.find((f) => f.id === folderId);
  // Deep-audit P1-5 — a cold-opened deep link reaches this screen BEFORE the
  // folders store hydrates; without the flag the `!folder → back()` guard
  // below used to eject the user instantly even though the folder exists.
  const foldersHydrated = useUserFoldersStore((s) => s.hydrated);
  const removeFromUserFolder = useUserFoldersStore((s) => s.removeFromUserFolder);
  const renameUserFolder = useUserFoldersStore((s) => s.renameUserFolder);
  const setUserFolderIcon = useUserFoldersStore((s) => s.setUserFolderIcon);
  const deleteUserFolder = useUserFoldersStore((s) => s.deleteUserFolder);
  const showToast = useUiStore((s) => s.showToast);

  const selection = useVideoSelection();
  const [addSheetVisible, setAddSheetVisible] = useState(false);
  const [metaSheetVisible, setMetaSheetVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  // The folder's ordered members, filtered by the same rules feeds use.
  const folderVideos = useMemo(() => {
    if (!folder) {
      return [] as VideoRow[];
    }
    const usable = usableFolderVideoIds(folder.videoIds, videos);
    const out: VideoRow[] = [];
    for (const id of usable) {
      const v = videos.get(id);
      if (v && isLibraryVisible(v)) {
        out.push(v);
      }
    }
    return out;
  }, [folder, videos]);

  const counts = useMemo(() => {
    let unseen = 0;
    for (const v of folderVideos) {
      if (v.is_seen === 0) {
        unseen += 1;
      }
    }
    return { total: folderVideos.length, unseen };
  }, [folderVideos]);

  const selectedIds = useMemo(() => Array.from(selection.selected), [selection.selected]);

  useEffect(() => {
    if (selection.limitReached) {
      showToast(strings.selectionLimitToast);
      selection.clearLimitReached();
    }
    // `selection` rides along (identity changes per toggle, and the rule
    // asks for the whole object); the flag check inside keeps the behavior
    // identical — the toast still fires only when the cap flag flips up.
  }, [selection, selection.limitReached, selection.clearLimitReached, showToast]);

  // First hardware back during selection exits the selection, not the screen.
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

  // A folder deleted from under the screen pops back gracefully — but ONLY
  // once the store has hydrated (deep-audit P1-5): popping on a not-yet-
  // loaded store ejected cold deep links the moment they opened.
  useEffect(() => {
    if (foldersHydrated && !folder) {
      router.back();
    }
  }, [foldersHydrated, folder, router]);

  const handleVideoPress = useCallback(
    (videoId: string) => {
      stagePendingFeedQueue(folderVideos.map((v) => v.id));
      const realFolderId = videos.get(videoId)?.folder_id ?? 'unsorted';
      router.push(`/feed/${realFolderId}?startVideoId=${videoId}`);
    },
    [router, videos, folderVideos],
  );

  const handleVideoLongPress = useCallback(
    (videoId: string) => {
      if (!selection.active) {
        selection.enter(videoId);
      }
    },
    [selection],
  );

  // Deep-audit P1-5 — «تحديد الكل / مسح التحديد» parity with folder/[id]:
  // removing a batch from the folder used to demand tapping every cell one
  // by one. The folder's OWN order fills the (capped) batch.
  // G-03/G-09 (phase-5 audit) — "everything selected" must respect the 20-cap
  // (same fix as folder/[id]): the old `.every()` never flipped to true in
  // folders with more than 20 videos, so the button stayed «تحديد الكل» and
  // a second tap just re-filled the batch.
  const maxSelectable = Math.min(folderVideos.length, selection.maxCount);
  const allSelected = selection.active && maxSelectable > 0 && selectedIds.length >= maxSelectable;

  const selectAllInFolder = useCallback(() => {
    selection.selectAll(folderVideos.map((v) => v.id));
  }, [selection, folderVideos]);

  // M7 (review) — both bulk actions below cleared the busy overlay only in
  // .then, so a rejected promise (an openDatabase outage, a repo throw) left
  // the screen frozen with the spinner up until the app restarted. They now
  // end with the same guard the folder screen's delete/restore use.
  const bulkRemoveFromFolder = useCallback(() => {
    const n = selectedIds.length;
    setBusy(true);
    void removeFromUserFolder(folderId, selectedIds)
      .then(() => {
        setBusy(false);
        selection.exit();
        showToast(strings.removeFromFolderToast.replace('%1', String(n)));
      })
      .catch(
        guardBulkFailure('remove-from-folder', () => {
          setBusy(false);
          selection.exit();
          showToast(strings.bulkFailedToast);
        }),
      );
  }, [selectedIds, folderId, removeFromUserFolder, selection, showToast]);

  const bulkDelete = useCallback(() => {
    const n = selectedIds.length;
    appAlert(strings.bulkDeleteTitle, pluralizeCount(n, strings.videosCountForms), [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.delete,
        style: 'destructive',
        onPress: () => {
          setBusy(true);
          void deleteVideosCounted(selectedIds)
            .then((result) => {
              setBusy(false);
              selection.exit();
              showToast(deleteToastText(result, deleteToastStrings));
            })
            .catch(
              guardBulkFailure('delete', () => {
                setBusy(false);
                selection.exit();
                showToast(strings.deleteFailedToast);
              }),
            );
        },
      },
    ]);
  }, [selectedIds, selection, showToast]);

  const selectionActions = useMemo<SelectionAction[]>(
    () => [
      {
        key: 'removeFromFolder',
        label: strings.removeFromFolder,
        icon: 'remove-circle-outline',
        onPress: bulkRemoveFromFolder,
      },
      {
        key: 'delete',
        label: strings.bulkDelete,
        icon: 'trash-outline',
        destructive: true,
        onPress: bulkDelete,
      },
    ],
    [bulkRemoveFromFolder, bulkDelete],
  );

  const confirmDeleteFolder = useCallback(() => {
    appAlert(
      strings.deleteFolderConfirmTitle,
      strings.deleteFolderConfirmBody.replace('%1', folder?.name ?? ''),
      [
        { text: strings.cancel, style: 'cancel' },
        {
          text: strings.delete,
          style: 'destructive',
          onPress: () => {
            void deleteUserFolder(folderId)
              .then(() => {
                showToast(strings.folderDeletedToast);
                router.back();
              })
              // Full-review fix 7 — a failed delete used to vanish silently:
              // no toast, no error log, and the screen just stayed open.
              .catch((error: unknown) => {
                appendErrorLog({
                  message: `[user-folder] delete threw: ${error instanceof Error ? error.message : String(error)}`,
                  at: Date.now(),
                });
                showToast(strings.deleteFailedToast);
              });
          },
        },
      ],
    );
  }, [folder?.name, deleteUserFolder, folderId, showToast, router]);

  const title = folder?.name ?? '';
  const folderIcon = (folder?.icon ?? 'folder') as IconName;

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
      {selection.active ? (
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
            {/* 8.2.0 — same header as the device-folder screen: the count
                carries the user's cap, and the subtitle is just the name. */}
            <Text style={styles.title} numberOfLines={1}>
              {strings.selectionCountOfCap
                .replace('%1', String(selection.count))
                .replace('%2', String(selection.maxCount))}
            </Text>
            <Text style={styles.subtitle}>{title}</Text>
          </View>
          <Pressable
            style={[styles.selectToggle, { borderColor: accent }]}
            onPress={() => (allSelected ? selection.selectAll([]) : selectAllInFolder())}
            accessibilityLabel={allSelected ? strings.clearSelection : strings.selectAll}
          >
            <Icon
              name={allSelected ? 'remove-circle-outline' : 'checkmark-circle-outline'}
              size={18}
              color={accent}
            />
            {/* 8.2.0 — theme text colour: the pill is transparent with an
                accent border, so the old "ink on the accent" black was
                invisible in dark mode here too. */}
            <Text style={styles.selectToggleText}>
              {allSelected ? strings.clearSelection : strings.selectAll}
            </Text>
          </Pressable>
        </View>
      ) : (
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
          {/* v6.8.2 — the shared IconChip (was a hand-drawn square). */}
          <IconChip name={folderIcon} size={20} side={38} tint={accent} />
          <View style={styles.headerInfo}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            <Text style={styles.subtitle}>
              {strings.userFolderPlaybackLabel} ·{' '}
              {pluralizeCount(counts.total, strings.videosCountForms)}
            </Text>
          </View>
          <Pressable
            style={[styles.menuButton, { borderColor: withAlpha(accent, 0.5) }]}
            onPress={() => setMetaSheetVisible(true)}
            accessibilityRole="button"
            accessibilityLabel={strings.edit}
          >
            <Icon name="create-outline" size={20} color={accent} />
          </Pressable>
          <Pressable
            style={[styles.menuButton, { borderColor: withAlpha(colors.danger, 0.5) }]}
            onPress={confirmDeleteFolder}
            accessibilityRole="button"
            accessibilityLabel={strings.deleteFolder}
          >
            <Icon name="trash-outline" size={20} color={colors.danger} />
          </Pressable>
        </View>
      )}

      {!selection.active && folderVideos.length > 0 ? (
        <View style={styles.actionsRow}>
          <Pressable
            style={styles.playButton}
            onPress={() => {
              stagePendingFeedQueue(folderVideos.map((v) => v.id));
              const first = folderVideos[0];
              router.push(`/feed/${first.folder_id}?startVideoId=${first.id}`);
            }}
            accessibilityRole="button"
            accessibilityLabel={strings.play}
          >
            <Icon name="play" size={18} color={accent} />
            <Text style={styles.playText}>{strings.play}</Text>
          </Pressable>
          <Pressable
            style={styles.addButton}
            onPress={() => setAddSheetVisible(true)}
            accessibilityRole="button"
            accessibilityLabel={strings.userFolderAddVideos}
          >
            <Icon name="add" size={18} color={accent} />
            <Text style={styles.addText}>{strings.userFolderAddVideos}</Text>
          </Pressable>
        </View>
      ) : null}

      {folderVideos.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Icon name={folderIcon} size={44} color={colors.textTertiary} />
          <Text style={styles.emptyTitle}>{strings.userFolderEmptyTitle}</Text>
          <Text style={styles.emptyBody}>{strings.userFolderEmptyBody}</Text>
          <Pressable
            style={styles.emptyButton}
            onPress={() => setAddSheetVisible(true)}
            accessibilityRole="button"
          >
            <Icon name="add" size={18} color={accent} />
            <Text style={styles.emptyButtonText}>{strings.userFolderAddVideos}</Text>
          </Pressable>
        </View>
      ) : (
        <VideoGrid
          style={styles.gridFlex}
          videos={folderVideos}
          commentCounts={commentCounts}
          onVideoPress={handleVideoPress}
          onVideoLongPress={handleVideoLongPress}
          selection={selection.active ? selection : null}
          contentContainerStyle={
            selection.active || busy ? [styles.gridWrap, styles.gridWrapClearance] : styles.gridWrap
          }
        />
      )}

      {selection.active && selection.count > 0 && !busy ? (
        <SelectionBar actions={selectionActions} />
      ) : null}
      {busy ? (
        <View style={styles.busyBar} pointerEvents="auto">
          <ActivityIndicator size="small" color={colors.textSecondary} />
          <Text style={styles.busyText}>{strings.preparing}</Text>
        </View>
      ) : null}

      {/* Add-videos: the full picker, appending to THIS folder. */}
      <AddVideosToFolderSheet
        visible={addSheetVisible}
        folderId={folderId}
        existingIds={folder?.videoIds ?? []}
        onClose={() => setAddSheetVisible(false)}
      />
      {/* Rename / change icon. */}
      <FolderMetaSheet
        visible={metaSheetVisible}
        title={strings.renameFolder}
        initialName={title}
        initialIcon={folder?.icon ?? 'folder'}
        submitLabel={strings.confirm}
        onSubmit={(name, icon) => {
          setMetaSheetVisible(false);
          // G-09 (phase-5 audit) — the success toast used to fire before the
          // writes settled; it now follows them (a failed write still logs
          // via the store, but the UI no longer celebrates ahead of the DB).
          void (async () => {
            const nameOk = await renameUserFolder(folderId, name);
            const iconOk = await setUserFolderIcon(folderId, icon);
            showToast(nameOk && iconOk ? strings.folderRenamedToast : strings.folderSaveFailed);
          })();
        }}
        onClose={() => setMetaSheetVisible(false)}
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
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  backButton: {
    width: hitTarget,
    height: hitTarget,
    // v6.8.2 — marginLeft → marginStart: the optical nudge toward the
    // screen edge must follow the READING direction (it pulled the wrong
    // way — into the title — under RTL).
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
    includeFontPadding: false,
  },
  menuButton: {
    width: 42,
    height: 42,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** Deep-audit P1-5 — the selection header's «تحديد الكل» toggle (same
   *  shape as folder/[id]). */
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
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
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
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.xl,
    minHeight: 48,
    justifyContent: 'center',
  },
  addText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xxl,
    gap: spacing.md,
  },
  emptyTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
  },
  emptyBody: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    textAlign: 'center',
    // v6.8.2 — pinned 22 → relative 1.5×: scales with the family's metrics.
    lineHeight: fontSizes.md * 1.5,
  },
  emptyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.elevated,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xl,
    minHeight: 48,
    marginTop: spacing.sm,
  },
  emptyButtonText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  gridWrap: {
    padding: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  gridWrapClearance: {
    paddingBottom: 140,
  },
  gridFlex: {
    flex: 1,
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
