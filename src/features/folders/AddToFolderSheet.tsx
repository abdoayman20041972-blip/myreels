import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { CreateFolderSheet } from '@/features/folders/CreateFolderSheet';
import { Icon, type IconName } from '@/ui/Icon';
import { IconChip } from '@/ui/IconChip';
import { useAccent } from '@/ui/useAccent';
import { useUiStore } from '@/state/uiStore';
import { useUserFoldersStore, useVisibleUserFolders } from '@/state/userFoldersStore';
import { useLibraryStore } from '@/state/libraryStore';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, radius, spacing, withAlpha } from '@/ui/theme';
import { hapticSuccess } from '@/ui/haptics';
import { canAddToUserFolder, usableFolderVideoIds } from '@/domain/userFolders';
import { pluralizeCount } from '@/domain/arabicPlural';

/**
 * v6.5 — «إضافة إلى مجلد» from the reels feed's more sheet: the app's
 * reels-page settings menu now carries the option next to delete/hide, and
 * this sheet lists ONLY the folders the USER created («ويظهر لي المجلدات
 * التي أنشأتها أنا فقط») + a «مجلد جديد» row that creates one seeded with
 * the current video.
 */
export function AddToFolderSheet({
  visible,
  videoId,
  onClose,
}: {
  visible: boolean;
  videoId: string | null;
  onClose: () => void;
}): React.JSX.Element | null {
  const accent = useAccent();
  const userFolders = useVisibleUserFolders();
  const addToUserFolder = useUserFoldersStore((s) => s.addToUserFolder);
  const videos = useLibraryStore((s) => s.videos);
  const showToast = useUiStore((s) => s.showToast);
  const [createVisible, setCreateVisible] = useState(false);

  const canAdd = useMemo(
    () => (videoId ? canAddToUserFolder(videos.get(videoId)) : false),
    [videoId, videos],
  );

  // G-01 (phase-5 audit) — the seed ids passed to CreateFolderSheet must be
  // a STABLE reference while that sheet is open, or its open-sync effect
  // re-runs on every unrelated re-render here and resets the selection.
  const createSeedIds = useMemo(() => (videoId && canAdd ? [videoId] : []), [videoId, canAdd]);

  const foldersWithCounts = useMemo(
    () =>
      userFolders.map((f) => ({
        folder: f,
        count: usableFolderVideoIds(f.videoIds, videos).length,
      })),
    [userFolders, videos],
  );

  if (!visible) {
    return null;
  }

  return (
    <>
      <Sheet visible={visible && !createVisible} onClose={onClose}>
        <SheetHandle />
        <Text style={styles.title}>{strings.addToFolderTitle}</Text>
        {foldersWithCounts.length === 0 ? (
          <Text style={styles.empty}>{strings.addToFolderEmpty}</Text>
        ) : (
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {foldersWithCounts.map(({ folder, count }) => (
              <Pressable
                key={folder.id}
                style={({ pressed }) => [
                  styles.row,
                  pressed && { backgroundColor: withAlpha(accent, 0.1) },
                ]}
                onPress={() => {
                  if (!videoId || !canAdd) {
                    return;
                  }
                  // G-09 (phase-5 audit) — addToUserFolder reports how many
                  // ids were ACTUALLY added: the folder that already holds
                  // this video (or a failed write) must not vibrate/show a
                  // success toast that never happened.
                  void addToUserFolder(folder.id, [videoId]).then((added) => {
                    if (added > 0) {
                      hapticSuccess();
                      showToast(strings.addedToFolderToast.replace('%1', folder.name));
                    }
                    onClose();
                  });
                }}
                accessibilityRole="button"
                accessibilityLabel={folder.name}
              >
                {/* v6.8.2 — the shared IconChip (was a hand-drawn square). */}
                <IconChip name={folder.icon as IconName} size={20} side={40} tint={accent} />
                <View style={styles.rowInfo}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {folder.name}
                  </Text>
                  <Text style={styles.rowCount}>
                    {pluralizeCount(count, strings.videosCountForms)}
                  </Text>
                </View>
                <Icon name="add" size={22} color={colors.textSecondary} />
              </Pressable>
            ))}
          </ScrollView>
        )}
        <Pressable
          style={({ pressed }) => [
            styles.newRow,
            pressed && { backgroundColor: withAlpha(accent, 0.1) },
          ]}
          onPress={() => {
            if (!videoId) {
              return;
            }
            setCreateVisible(true);
          }}
          accessibilityRole="button"
          accessibilityLabel={strings.a11yCreateFolder}
        >
          {/* v6.8.2 — the shared IconChip (was a hand-drawn square). */}
          <IconChip name="add" size={20} side={40} tint={accent} />
          {/* 8.2.0 — theme text colour: this row has no fill of its own, so
              the "ink on the accent" black was invisible in dark mode. */}
          <Text style={styles.rowName}>{strings.createFolderTitle}</Text>
        </Pressable>
      </Sheet>
      {/* Create seeded with the current video → straight to the name step. */}
      <CreateFolderSheet
        visible={createVisible}
        preselectedIds={createSeedIds}
        startAtNameStep
        onClose={() => setCreateVisible(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  empty: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    textAlign: 'center',
    // v6.8.2 — pinned 22 → relative 1.5× the font size.
    lineHeight: fontSizes.md * 1.5,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
  },
  list: {
    maxHeight: 320,
  },
  listContent: {
    paddingHorizontal: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: hitTarget + 8,
    paddingHorizontal: spacing.md,
    borderRadius: radius.card,
  },
  newRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: hitTarget + 8,
    paddingHorizontal: spacing.md,
    borderRadius: radius.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  rowInfo: {
    flex: 1,
  },
  rowName: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
    includeFontPadding: false,
  },
  rowCount: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    marginTop: 1,
    includeFontPadding: false,
  },
});
