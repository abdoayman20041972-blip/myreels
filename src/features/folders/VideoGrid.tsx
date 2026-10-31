import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Icon } from '@/ui/Icon';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, spacing, absoluteFill } from '@/ui/theme';
import { getThumbnail } from '@/services/thumbnails';
import { watchedFraction } from '@/domain/watchedProgress';
import type { VideoRow } from '@/data/types';

/**
 * 3-column video grid with lazy disk-cached thumbnails (plan 6.4).
 * Overlays: duration (bottom-left), heart if liked, accent dot if unseen,
 * note icon if it has comments. Tap opens the feed at that video.
 * Phase 5: a thin accent progress bar at the bottom edge shows how far a
 * partially-watched video got — the visual counterpart of Phase 4's resume
 * (a half-watched movie now looks half-watched in the grid).
 * v2.5: `selection` turns taps into checkmarks (multi-select mode); the
 * unseen dot makes room for the check circle while active.
 * v2.6: app-only videos (is_private=1) carry a shield-checkmark pill at the
 * top-center — "هذا الفيديو داخل التطبيق فقط".
 *
 * v3.0 — PERFORMANCE REBUILD (the "selection is very slow on big folders"
 * fix): the grid is a VIRTUALIZED FlatList now (numColumns=3, only the
 * visible window is mounted) and every cell is React.memo'd with stable
 * handlers, so toggling a checkmark re-renders exactly ONE cell instead of
 * the whole library. A 10,000-video folder now costs the same as a
 * 30-video one.
 */

export type GridSelection = {
  active: boolean;
  isSelected: (id: string) => boolean;
  onToggle: (id: string) => void;
};

type VideoGridProps = {
  videos: VideoRow[];
  commentCounts: Record<string, number>;
  onVideoPress: (videoId: string) => void;
  /** v2.1: long-press (hidden folder: unhide action). */
  onVideoLongPress?: ((videoId: string) => void) | null;
  /** v2.5: multi-select state (optional — omitted outside selection mode). */
  selection?: GridSelection | null;
  /** v3.0: the grid virtualizes ITSELF — these forward to the FlatList. */
  contentContainerStyle?: StyleProp<ViewStyle>;
  refreshControl?: React.ReactElement | null;
  keyboardShouldPersistTaps?: 'always' | 'never' | 'handled';
  style?: StyleProp<{ flex?: number }>;
};

type ThumbState = { uri: string | null; failed: boolean };

function ThumbCell({
  video,
  counts,
  selectable,
  selected,
}: {
  video: VideoRow;
  counts: Record<string, number>;
  selectable: boolean;
  selected: boolean;
}): React.JSX.Element {
  const [state, setState] = useState<ThumbState>({ uri: null, failed: false });
  const accent = useAccent();

  useEffect(() => {
    let cancelled = false;
    setState({ uri: null, failed: false });
    getThumbnail(video.id, video.uri)
      .then((uri) => {
        if (!cancelled) {
          setState({ uri, failed: false });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState({ uri: null, failed: true });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [video.id, video.uri]);

  const durationLabel = useMemo(() => {
    const total = Math.max(0, Math.floor(video.duration_ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }, [video.duration_ms]);

  // Phase 5 — watched-progress fraction (null = no bar).
  const progress = useMemo(
    () => watchedFraction(video.watched_ms, video.duration_ms),
    [video.watched_ms, video.duration_ms],
  );

  return (
    <View style={styles.cell}>
      {state.uri ? (
        <Image source={{ uri: state.uri }} style={styles.thumb} resizeMode="cover" />
      ) : (
        <View style={styles.thumbPlaceholder}>
          {state.failed ? null : <ActivityIndicator size="small" color={colors.textSecondary} />}
        </View>
      )}
      {selectable ? (
        <View
          style={[
            styles.checkCircle,
            selected && { backgroundColor: accent, borderColor: accent },
          ]}
        >
          {selected ? <Icon name="checkmark" size={16} color={colors.text} /> : null}
        </View>
      ) : video.is_seen === 0 ? (
        <View style={[styles.unseenDot, { backgroundColor: accent }]} />
      ) : null}
      {video.is_private === 1 ? (
        <View style={styles.appOnlyPill} pointerEvents="none">
          <Icon name="shield-checkmark" size={12} color={accent} />
        </View>
      ) : null}
      <Text style={styles.duration}>{durationLabel}</Text>
      {video.liked === 1 ? (
        <View style={styles.heartBadge}>
          <Icon name="heart" size={13} color={accent} />
        </View>
      ) : null}
      {(counts[video.id] ?? 0) > 0 ? (
        <View style={styles.noteBadge}>
          <Icon name="document-text" size={13} color={colors.text} />
        </View>
      ) : null}
      {progress != null ? (
        <View style={styles.progressTrack} pointerEvents="none">
          <View
            style={[styles.progressFill, { width: `${Math.round(progress * 100)}%`, backgroundColor: accent }]}
          />
        </View>
      ) : null}
    </View>
  );
}

/** One grid cell: pressable wrapper + memoized thumbnail content. The memo
 *  comparison is what makes selection cheap — only the cell whose `selected`
 *  flip actually changed re-renders. */
const GridCell = memo(function GridCell({
  video,
  counts,
  selectable,
  selected,
  onPress,
  onLongPress,
}: {
  video: VideoRow;
  counts: Record<string, number>;
  selectable: boolean;
  selected: boolean;
  onPress: (videoId: string) => void;
  onLongPress?: ((videoId: string) => void) | null;
}): React.JSX.Element {
  return (
    <Pressable
      style={styles.cellWrap}
      onPress={() => onPress(video.id)}
      onLongPress={onLongPress ? () => onLongPress(video.id) : undefined}
      delayLongPress={350}
      accessibilityLabel={video.filename}
    >
      <ThumbCell video={video} counts={counts} selectable={selectable} selected={selected} />
    </Pressable>
  );
});

export function VideoGrid({
  videos,
  commentCounts,
  onVideoPress,
  onVideoLongPress,
  selection,
  contentContainerStyle,
  refreshControl,
  keyboardShouldPersistTaps,
  style,
}: VideoGridProps): React.JSX.Element {
  const selecting = selection?.active === true;

  const renderItem = useCallback(
    ({ item }: { item: VideoRow }) => (
      <GridCell
        video={item}
        counts={commentCounts}
        selectable={selecting}
        selected={selecting && selection ? selection.isSelected(item.id) : false}
        onPress={selecting && selection ? selection.onToggle : onVideoPress}
        onLongPress={onVideoLongPress}
      />
    ),
    [selecting, selection, onVideoPress, onVideoLongPress, commentCounts],
  );

  const keyExtractor = useCallback((item: VideoRow) => item.id, []);

  return (
    <FlatList
      style={style}
      data={videos}
      keyExtractor={keyExtractor}
      renderItem={renderItem}
      numColumns={3}
      // v3.0: virtualization tuning — ~30 cells (10 rows) cover the viewport
      // plus scroll-ahead; the rest mount as the user scrolls.
      initialNumToRender={30}
      maxToRenderPerBatch={15}
      windowSize={5}
      updateCellsBatchingPeriod={40}
      removeClippedSubviews
      contentContainerStyle={[styles.gridContent, contentContainerStyle]}
      refreshControl={refreshControl ?? undefined}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      showsVerticalScrollIndicator={false}
    />
  );
}

const CELL_GAP = 2;

const styles = StyleSheet.create({
  gridContent: {
    marginHorizontal: -CELL_GAP / 2,
  },
  cellWrap: {
    // In numColumns mode every column gets an equal flex share.
    flex: 1 / 3,
    padding: CELL_GAP / 2,
  },
  cell: {
    aspectRatio: 9 / 14,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  thumb: {
    ...absoluteFill,
  },
  thumbPlaceholder: {
    ...absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  duration: {
    position: 'absolute',
    left: spacing.xs,
    bottom: spacing.xs,
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    textShadowColor: 'rgba(0,0,0,0.9)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  heartBadge: {
    position: 'absolute',
    right: spacing.xs,
    bottom: spacing.xs,
  },
  unseenDot: {
    position: 'absolute',
    top: spacing.xs,
    right: spacing.xs,
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  checkCircle: {
    position: 'absolute',
    top: spacing.xs,
    right: spacing.xs,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  appOnlyPill: {
    position: 'absolute',
    top: spacing.xs,
    left: '50%',
    marginLeft: -11,
    width: 22,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  noteBadge: {
    position: 'absolute',
    top: spacing.xs,
    left: spacing.xs,
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
  progressFill: {
    height: '100%',
  },
});
