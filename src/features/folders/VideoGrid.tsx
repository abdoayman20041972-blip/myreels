import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, radius, spacing, absoluteFill } from '@/ui/theme';
import { getThumbnail } from '@/services/thumbnails';
import type { VideoRow } from '@/data/types';

/**
 * 3-column video grid with lazy disk-cached thumbnails (plan 6.4).
 * Overlays: duration (bottom-left), heart if liked, accent dot if unseen,
 * note icon if it has comments. Tap opens the feed at that video.
 */

type VideoGridProps = {
  videos: VideoRow[];
  commentCounts: Record<string, number>;
  onVideoPress: (videoId: string) => void;
};

type ThumbState = { uri: string | null; failed: boolean };

function ThumbCell({ video, counts }: { video: VideoRow; counts: Record<string, number> }) {
  const [state, setState] = useState<ThumbState>({ uri: null, failed: false });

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

  return (
    <View style={styles.cell}>
      {state.uri ? (
        <Image source={{ uri: state.uri }} style={styles.thumb} resizeMode="cover" />
      ) : (
        <View style={styles.thumbPlaceholder}>
          {state.failed ? null : <ActivityIndicator size="small" color={colors.textSecondary} />}
        </View>
      )}
      <Text style={styles.duration}>{durationLabel}</Text>
      {video.liked === 1 ? (
        <View style={styles.heartBadge}>
          <Icon name="heart" size={13} color={colors.accent} />
        </View>
      ) : null}
      {video.is_seen === 0 ? <View style={styles.unseenDot} /> : null}
      {(counts[video.id] ?? 0) > 0 ? (
        <View style={styles.noteBadge}>
          <Icon name="document-text" size={13} color={colors.text} />
        </View>
      ) : null}
    </View>
  );
}

export function VideoGrid({
  videos,
  commentCounts,
  onVideoPress,
}: VideoGridProps): React.JSX.Element {
  return (
    <View style={styles.grid}>
      {videos.map((video) => (
        <Pressable
          key={video.id}
          style={styles.cellWrap}
          onPress={() => onVideoPress(video.id)}
          accessibilityLabel={video.filename}
        >
          <ThumbCell video={video} counts={commentCounts} />
        </Pressable>
      ))}
    </View>
  );
}

const CELL_GAP = 2;

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -CELL_GAP / 2,
  },
  cellWrap: {
    width: '33.3333%',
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
    backgroundColor: colors.accent,
  },
  noteBadge: {
    position: 'absolute',
    top: spacing.xs,
    left: spacing.xs,
  },
});
