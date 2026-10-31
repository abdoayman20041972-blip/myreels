import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VideoGrid } from '@/features/folders/VideoGrid';
import { SelectionBar, type SelectionAction } from '@/features/folders/SelectionBar';
import { useVideoSelection } from '@/features/folders/useVideoSelection';
import { isInHiddenFolder } from '@/domain/visibility';
import { useLibraryStore } from '@/state/libraryStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { deleteVideosFromDevice } from '@/services/videoDelete';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, spacing } from '@/ui/theme';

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
 */
export default function HiddenFolderScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const videos = useLibraryStore((s) => s.videos);
  const commentCounts = useLibraryStore((s) => s.commentCounts);
  const showToast = useUiStore((s) => s.showToast);
  const [bulkBusy, setBulkBusy] = useState(false);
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

  const selectedIds = useMemo(
    () => hiddenVideos.filter((v) => selection.isSelected(v.id)).map((v) => v.id),
    [hiddenVideos, selection],
  );

  const bulkUnhide = () => {
    const n = selectedIds.length;
    Alert.alert(strings.unhide, `${n} ${strings.videosCount}`, [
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
    ]);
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

  const selectionActions = useMemo<SelectionAction[]>(
    () => [
      { key: 'unhide', label: strings.bulkUnhide, icon: 'lock-open-outline', onPress: bulkUnhide },
      { key: 'delete', label: strings.bulkDelete, icon: 'trash-outline', destructive: true, onPress: bulkDelete },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedIds],
  );

  const allSelected = selection.active && selectedIds.length === hiddenVideos.length;

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.headerRow}>
        <Pressable
          onPress={() => (selection.active ? selection.exit() : router.back())}
          style={styles.backButton}
          hitSlop={10}
          accessibilityLabel={selection.active ? strings.exitSelection : strings.back}
        >
          <Icon
            name={selection.active ? 'close' : 'chevron-back'}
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
          <Text style={styles.subtitle}>
            {selection.active
              ? strings.hiddenFolder
              : `${hiddenVideos.length} ${strings.videosCount}`}
          </Text>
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
          <Icon name="lock-closed" size={22} color={colors.textSecondary} />
        )}
      </View>

      {hiddenVideos.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Icon name="lock-closed-outline" size={48} color={colors.textSecondary} />
          <Text style={styles.emptyText}>{strings.hiddenEmpty}</Text>
          <Text style={styles.noteText}>{strings.hiddenNote}</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.gridWrap}>
          <VideoGrid
            videos={hiddenVideos}
            commentCounts={commentCounts}
            onVideoPress={(videoId) => router.push(`/feed/hidden?startVideoId=${videoId}`)}
            onVideoLongPress={(videoId) => {
              // Enter selection ONCE; a long-press while already selecting must
              // not reset the user's current selection.
              if (!selection.active) {
                selection.enter(videoId);
              }
            }}
            selection={selection.active ? selection : null}
          />
        </ScrollView>
      )}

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
  noteText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    textAlign: 'center',
  },
  busyBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.elevated,
    alignItems: 'center',
    paddingVertical: spacing.lg,
  },
  busyText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
});
