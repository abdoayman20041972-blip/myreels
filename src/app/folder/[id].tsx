import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VideoGrid } from '@/features/folders/VideoGrid';
import { nextSortMode, sortVideos, type SortMode } from '@/domain/videoSort';
import { isLibraryVisible } from '@/domain/visibility';
import type { VideoRow } from '@/data/types';
import { useLibraryStore } from '@/state/libraryStore';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';

/**
 * Folder detail (plan 6.4): header with name/counts + prominent play button
 * (starts the folder feed, unseen first), 3-column grid, segmented filter
 * الكل / غير مشاهد / المعجب بها.
 * Phase 4: back and play use Ionicons glyphs (consistency with the feed's
 * icon language; the old text ‹/تشغيل-only button rendered inconsistently
 * across device fonts).
 * Phase 5: sort chip cycling الأحدث ← الأقدم ← الاسم ← الأطول ('newest'
 * reproduces the previous hard-wired file_created_at desc exactly).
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

  const folder = folders.get(folderId);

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

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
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
        {/* Phase 5 — sort chip: one tap cycles to the next mode; the label
            always shows the CURRENT mode. Wraps to its own line on narrow
            screens (filterRow has flexWrap). */}
        <Pressable
          style={[styles.filterChip, styles.sortChip]}
          onPress={() => setSort((mode) => nextSortMode(mode))}
          accessibilityLabel={strings.a11ySortButton}
        >
          <Icon name="swap-vertical" size={14} color={colors.textSecondary} />
          <Text style={styles.filterText}>{SORT_LABELS[sort]}</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.gridWrap}>
        {folderVideos.length === 0 ? (
          <Text style={styles.empty}>{strings.emptyFolder}</Text>
        ) : (
          <VideoGrid
            videos={folderVideos}
            commentCounts={commentCounts}
            onVideoPress={(videoId) => router.push(`/feed/${folderId}?startVideoId=${videoId}`)}
          />
        )}
      </ScrollView>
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
});
