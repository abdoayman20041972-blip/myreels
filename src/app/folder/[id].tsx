import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VideoGrid } from '@/features/folders/VideoGrid';
import { useLibraryStore } from '@/state/libraryStore';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';

/**
 * Folder detail (plan 6.4): header with name/counts + prominent play button
 * (starts the folder feed, unseen first), 3-column grid, segmented filter
 * الكل / غير مشاهد / المعجب بها.
 * Phase 4: back and play use Ionicons glyphs (consistency with the feed's
 * icon language; the old text ‹/تشغيل-only button rendered inconsistently
 * across device fonts).
 */
type Filter = 'all' | 'unseen' | 'liked';

export default function FolderDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id: string }>();
  const folderId = params.id ?? '';

  const videos = useLibraryStore((s) => s.videos);
  const folders = useLibraryStore((s) => s.folders);
  const commentCounts = useLibraryStore((s) => s.commentCounts);
  const [filter, setFilter] = useState<Filter>('all');

  const folder = folders.get(folderId);

  const folderVideos = useMemo(() => {
    const list: import('@/data/types').VideoRow[] = [];
    for (const v of videos.values()) {
      if (v.folder_id === folderId && v.is_missing === 0) {
        list.push(v);
      }
    }
    list.sort((a, b) => b.file_created_at - a.file_created_at);
    if (filter === 'unseen') {
      return list.filter((v) => v.is_seen === 0);
    }
    if (filter === 'liked') {
      return list.filter((v) => v.liked === 1);
    }
    return list;
  }, [videos, folderId, filter]);

  const counts = useMemo(() => {
    let total = 0;
    let unseen = 0;
    for (const v of videos.values()) {
      if (v.folder_id === folderId && v.is_missing === 0) {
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
          style={styles.playButton}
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
            style={[styles.filterChip, filter === key && styles.filterChipActive]}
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
    backgroundColor: colors.accent,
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
  filterChipActive: {
    backgroundColor: colors.elevated,
    borderColor: colors.accent,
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
