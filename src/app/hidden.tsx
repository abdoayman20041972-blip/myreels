import { appAlert } from '@/ui/appDialog';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DecoyGuard } from '@/features/security/DecoyGuard';
import { VideoGrid } from '@/features/folders/VideoGrid';
import { SelectionBar, type SelectionAction } from '@/features/folders/SelectionBar';
import { useVideoSelection } from '@/features/folders/useVideoSelection';
import { guardBulkFailure } from '@/features/folders/bulkGuard';
import { isInHiddenFolder } from '@/domain/visibility';
import { pluralizeCount } from '@/domain/arabicPlural';
import { useLibraryStore } from '@/state/libraryStore';
import { stagePendingFeedQueue } from '@/state/pendingQueue';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { deleteVideosCounted } from '@/services/videoDelete';
import { deleteToastText } from '@/domain/deleteToast';
import { deleteToastStrings } from '@/ui/deleteToastStrings';
import { Icon } from '@/ui/Icon';
import { IconChip } from '@/ui/IconChip';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, spacing, tints } from '@/ui/theme';

/**
 * v2.1 — the hidden folder screen.
 *
 * - Reached from the folders tab (pseudo card) or the settings action row;
 *   both go through useHiddenAccess, which enforces the password gate.
 * - Guard: if a password exists but the session is not unlocked, bounce back
 *   to the folders tab (covers deep links / state loss).
 * - Leaving the screen (pop) re-locks the session — but merely pushing the
 *   feed on top does NOT (so returning from a video keeps you inside).
 *
 * v2.5 — MULTI-SELECT: long-press starts selection; the bar runs ONE
 * operation on the whole batch (إظهار / حذف). Un-hiding exports the files
 * back into the phone gallery; deleting removes them from the sandbox.
 *
 * v3.0 — same performance rebuild as the folder screen: virtualized grid,
 * useCallback-stable handlers, the 20-selection cap with a toast, and live
 * bulk progress in the busy bar.
 */
function HiddenFolderScreenInner() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const videos = useLibraryStore((s) => s.videos);
  const commentCounts = useLibraryStore((s) => s.commentCounts);
  const showToast = useUiStore((s) => s.showToast);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);
  const selection = useVideoSelection();
  const hiddenHasPassword = useSettingsStore((s) => s.hiddenPwHash != null);
  const hiddenUnlocked = useUiStore((s) => s.hiddenUnlocked);
  const allowed = !hiddenHasPassword || hiddenUnlocked;

  // Bounce back when the session is not unlocked (password set).
  useFocusEffect(
    useCallback(() => {
      if (!allowed) {
        router.replace('/(tabs)/folders');
      }
    }, [allowed, router]),
  );

  // Pop (leaving the screen) -> relock the session. Plain unmount effect on
  // purpose: a useFocusEffect cleanup would also fire when the feed is pushed
  // on top, kicking the user out on return.
  useEffect(
    () => () => {
      useUiStore.getState().setHiddenUnlocked(false);
    },
    [],
  );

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

  const hiddenVideos = useMemo(() => {
    const list = [];
    for (const v of videos.values()) {
      if (isInHiddenFolder(v)) {
        list.push(v);
      }
    }
    list.sort((a, b) => b.file_created_at - a.file_created_at);
    return list;
  }, [videos]);

  // ---- v2.5 bulk operations ----

  // v3.0: the selection set is screen-local and capped at 20 — read it
  // directly (O(batch), no full-list filter per toggle).
  const selectedIds = useMemo(
    () => Array.from(selection.selected),
    [selection.selected],
  );

  // v3.0 — toast once when the 20-cap rejects a tap.
  useEffect(() => {
    if (selection.limitReached) {
      showToast(strings.selectionLimitToast);
      selection.clearLimitReached();
    }
  }, [selection, selection.limitReached, selection.clearLimitReached, showToast]);

  const bulkUnhide = useCallback(() => {
    const n = selectedIds.length;
    appAlert(strings.unhide, pluralizeCount(n, strings.videosCountForms), [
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

  const selectionActions = useMemo<SelectionAction[]>(
    () => [
      { key: 'unhide', label: strings.bulkUnhide, icon: 'lock-open-outline', onPress: bulkUnhide },
      { key: 'delete', label: strings.bulkDelete, icon: 'trash-outline', destructive: true, onPress: bulkDelete },
    ],
    [bulkUnhide, bulkDelete],
  );

  const allSelected =
    selection.active && hiddenVideos.length > 0 && selectedIds.length === hiddenVideos.length;

  // v3.0 — stable grid handlers (identity flips only on mode change).
  // v6.3 — a tap stages the grid order (newest first, as displayed) as the
  // feed queue; the tapped video keeps its natural slot (request #2).
  const handleVideoPress = useCallback(
    (videoId: string) => {
      stagePendingFeedQueue(hiddenVideos.map((v) => v.id));
      router.push(`/feed/hidden?startVideoId=${videoId}`);
    },
    [router, hiddenVideos],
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

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.headerRow}>
        <Pressable
          onPress={() => (selection.active ? selection.exit() : router.back())}
          style={styles.backButton}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={selection.active ? strings.exitSelection : strings.back}
        >
          {/* v6.6 — RTL back chevron points RIGHT (›); close stays for
              exiting multi-select. */}
          <Icon
            name={selection.active ? 'close' : 'chevron-forward'}
            size={28}
            color={colors.text}
          />
        </Pressable>
        <View style={styles.headerInfo}>
          <Text style={styles.title} numberOfLines={1}>
            {selection.active
              ? `${selection.count} ${strings.selectedCountLabel}`
              : strings.hiddenFolder}
          </Text>
          {/* v6.8.1 — the video COUNT line is gone from the header (the
              folder's size is not shown anywhere anymore); the selection
              counter above stays — it's the user's own in-flight action. */}
          {selection.active ? (
            <Text style={styles.subtitle}>
              {`${strings.hiddenFolder} · ${strings.selectionLimitLabel.replace('%1', String(selection.maxCount))}`}
            </Text>
          ) : null}
        </View>
        {selection.active ? (
          <Pressable
            style={styles.selectToggle}
            onPress={() =>
              allSelected
                ? selection.selectAll([])
                : selection.selectAll(hiddenVideos.map((v) => v.id))
            }
            accessibilityLabel={allSelected ? strings.clearSelection : strings.selectAll}
          >
            <Icon
              name={allSelected ? 'remove-circle-outline' : 'checkmark-circle-outline'}
              size={18}
              color={colors.text}
            />
          </Pressable>
        ) : (
          /* v6.8.2 — the header lock rides the shared IconChip now (the
              folder's amber tint), matching the folder screens' headers. */
          <IconChip name="lock-closed" size={20} side={38} tint={tints.amber} />
        )}
      </View>

      {/* Full-review fix 5 — no export and allowBackup=false: uninstall,
          clear data or a new phone loses the vault; say it plainly. */}
      {!selection.active && allowed ? (
        <View style={styles.lossWarningRow}>
          <Icon name="warning-outline" size={16} color={colors.textSecondary} />
          <Text style={styles.lossWarningText}>
            {strings.vaultLossWarning}
            {'\n'}
            {strings.encryptionHiddenNote}
          </Text>
        </View>
      ) : null}

      {/* 8.1.2 — L16: nothing renders before the guard allows the session. The
          grid used to be drawn unconditionally, so a deep link or a state
          restore could flash hidden thumbnails for a frame before the bounce
          effect above sent the user back. */}
      {!allowed ? (
        <View style={styles.gridFlex} />
      ) : hiddenVideos.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Icon name="lock-closed-outline" size={48} color={colors.textSecondary} />
          <Text style={styles.emptyText}>{strings.hiddenEmpty}</Text>
        </View>
      ) : (
        // v3.0 — the grid virtualizes itself; no outer ScrollView anymore.
        <VideoGrid
          style={styles.gridFlex}
          videos={hiddenVideos}
          commentCounts={commentCounts}
          onVideoPress={handleVideoPress}
          onVideoLongPress={handleVideoLongPress}
          selection={selection.active ? selection : null}
          // v5.6 — clearance above the selection/busy bar keeps the LAST row
          // reachable while it overlays the bottom.
          contentContainerStyle={
            selection.active || bulkBusy
              ? [styles.gridWrap, styles.gridWrapClearance]
              : styles.gridWrap
          }
        />
      )}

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
  lossWarningRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  lossWarningText: {
    flex: 1,
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    includeFontPadding: false,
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
  selectToggle: {
    width: hitTarget,
    height: hitTarget,
    alignItems: 'center',
    justifyContent: 'center',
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
  emptyWrap: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xxl,
    gap: spacing.md,
  },
  emptyText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
    textAlign: 'center',
  },
  busyBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.elevated,
    alignItems: 'center',
    flexDirection: 'row',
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

export default function HiddenFolderScreen() {
  return (
    <DecoyGuard>
      <HiddenFolderScreenInner />
    </DecoyGuard>
  );
}
