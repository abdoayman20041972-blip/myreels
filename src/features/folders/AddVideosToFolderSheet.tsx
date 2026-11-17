import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { VideoGrid } from '@/features/folders/VideoGrid';
import { Icon } from '@/ui/Icon';
import { useAccent } from '@/ui/useAccent';
import { useUiStore } from '@/state/uiStore';
import { useUserFoldersStore } from '@/state/userFoldersStore';
import { useLibraryStore } from '@/state/libraryStore';
import { strings } from '@/ui/strings.ar';
import { brandViolet, colors, fonts, fontSizes, radius, spacing, withAlpha } from '@/ui/theme';
import { matchesQuery } from '@/domain/search';
import { isLibraryVisible } from '@/domain/visibility';
import { pluralizeCount } from '@/domain/arabicPlural';
import { useDebouncedValue } from '@/ui/useDebouncedValue';
import { hapticSuccess } from '@/ui/haptics';
import type { VideoRow } from '@/data/types';

/**
 * v6.5 — «إضافة فيديوهات» to an EXISTING user folder: the same picker the
 * create flow uses (all app videos + search + tap-to-check), but the bottom
 * action APPENDS the fresh picks to the folder instead of creating one.
 */
export function AddVideosToFolderSheet({
  visible,
  folderId,
  existingIds,
  onClose,
}: {
  visible: boolean;
  folderId: string;
  /** The folder's current membership (pre-checked + excluded from counting). */
  existingIds: readonly string[];
  onClose: () => void;
}): React.JSX.Element | null {
  const insets = useSafeAreaInsets();
  const accent = useAccent();
  const videos = useLibraryStore((s) => s.videos);
  const commentCounts = useLibraryStore((s) => s.commentCounts);
  const addToUserFolder = useUserFoldersStore((s) => s.addToUserFolder);
  const showToast = useUiStore((s) => s.showToast);

  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());

  // Reset once the sheet closes (async hop), so a cancelled pick never
  // leaks into the next open.
  useEffect(() => {
    if (visible) {
      return undefined;
    }
    const t = setTimeout(() => {
      setSelected(new Set());
      setQuery('');
    }, 0);
    return () => clearTimeout(t);
  }, [visible]);

  const debouncedQuery = useDebouncedValue(query, 180);
  const members = useMemo(() => new Set(existingIds), [existingIds]);
  const candidates = useMemo(() => {
    const list: VideoRow[] = [];
    for (const v of videos.values()) {
      if (isLibraryVisible(v) && !members.has(v.id)) {
        list.push(v);
      }
    }
    list.sort((a, b) => b.file_created_at - a.file_created_at);
    return list;
  }, [videos, members]);
  const filtered = useMemo(() => {
    const q = (query.trim() === '' ? '' : debouncedQuery).trim();
    if (!q) {
      return candidates;
    }
    return candidates.filter(
      (v) => matchesQuery(v.custom_name ?? v.filename, q) || matchesQuery(v.filename, q),
    );
  }, [candidates, query, debouncedQuery]);

  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const submit = useCallback(() => {
    const picks = [...selected];
    if (picks.length === 0) {
      onClose();
      return;
    }
    void addToUserFolder(folderId, picks).then((added) => {
      hapticSuccess();
      if (added > 0) {
        showToast(strings.videosAddedToast.replace('%1', String(added)));
      }
      setSelected(new Set());
      setQuery('');
      onClose();
    });
  }, [selected, folderId, addToUserFolder, showToast, onClose]);

  if (!visible) {
    return null;
  }

  return (
    /* v6.5.2 — same fixed-height fix as CreateFolderSheet: the flex:1 grid
       needs a definite panel height or it collapses to zero on Android. */
    <Sheet visible onClose={onClose} height="80%">
      <SheetHandle />
      <Text style={styles.title}>{strings.userFolderAddVideos}</Text>
      <Text style={styles.stepHint}>{strings.createFolderPickHint}</Text>

      <View style={styles.searchRow}>
        <View style={[styles.searchBar, query.length > 0 && { borderColor: withAlpha(accent, 0.55) }]}>
          <Icon name="search" size={18} color={colors.textSecondary} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder={strings.searchPlaceholder}
            placeholderTextColor={colors.textSecondary}
            autoCorrect={false}
            returnKeyType="search"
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

      {filtered.length === 0 ? (
        <Text style={styles.empty}>{strings.searchEmpty}</Text>
      ) : (
        <VideoGrid
          style={styles.gridFlex}
          videos={filtered}
          commentCounts={commentCounts}
          onVideoPress={toggle}
          selection={{ active: true, isSelected: (id) => selected.has(id), onToggle: toggle }}
          contentContainerStyle={styles.gridContent}
          keyboardShouldPersistTaps="handled"
        />
      )}

      <View style={[styles.bottomBar, { paddingBottom: Math.max(spacing.md, insets.bottom) }]}>
        <Text style={styles.countText}>
          {selected.size > 0
            ? pluralizeCount(selected.size, strings.videosCountForms)
            : strings.createFolderNoVideos}
        </Text>
        <Pressable
          style={[styles.nextButton, selected.size === 0 && styles.nextDisabled]}
          disabled={selected.size === 0}
          onPress={submit}
          accessibilityRole="button"
          accessibilityLabel={strings.confirm}
        >
          <Text style={styles.nextButtonText}>{strings.confirm}</Text>
          <Icon name="checkmark" size={18} color={colors.text} />
        </Pressable>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  stepHint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    textAlign: 'center',
    marginHorizontal: spacing.lg,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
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
    minHeight: 44,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    paddingVertical: 0,
  },
  empty: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    textAlign: 'center',
    paddingVertical: spacing.xxl,
  },
  gridFlex: {
    flex: 1,
  },
  gridContent: {
    padding: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.elevated,
  },
  countText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
  nextButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 46,
    borderRadius: radius.pill,
    // v6.7 — the primary CTA wears the brand violet, not the red accent.
    backgroundColor: brandViolet,
    paddingHorizontal: spacing.xl,
  },
  nextDisabled: {
    opacity: 0.45,
  },
  nextButtonText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
  },
});
