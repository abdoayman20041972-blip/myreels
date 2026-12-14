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
import { useAccent, accentInk } from '@/ui/useAccent';
import { colors, fonts, fontSizes, radius, spacing, absoluteFill, overlay, tints } from '@/ui/theme';
import { getThumbnail } from '@/services/thumbnails';
import { EncryptedThumb } from '@/ui/EncryptedThumb';
import { watchedFraction } from '@/domain/watchedProgress';
import { useLibraryStore } from '@/state/libraryStore';
import { useLeakStore } from '@/state/leakStore';
import { formatClock } from '@/domain/seekGestures';
import { partitionAppOnly } from '@/domain/videoSort';
import { strings } from '@/ui/strings.ar';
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
 * fix): the grid is a VIRTUALIZED FlatList now, and every cell is React.memo'd
 * with stable handlers, so toggling a checkmark re-renders exactly ONE cell
 * instead of the whole library. A 10,000-video folder now costs the same as a
 * 30-video one.
 *
 * v4.1 — SECTIONED FOLDER VIEW: with `separateAppOnly` the list is chunked
 * into ROWS of 3 (a single-column FlatList of rows — full-width items are
 * impossible under numColumns) and a divider row is inserted between the
 * gallery group and the app-only group, so one folder view shows: regular
 * videos first, then a labeled divider, then the «خاص بالتطبيق» videos.
 * Virtualization is unchanged: rows mount lazily exactly like the old
 * numColumns cells did. The duration badge also moved to formatClock so a
 * 2h movie reads "2:00:00", not "120:00".
 */

const GRID_COLUMNS = 3;

type GridSelection = {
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
  /** G-05 (phase-5 audit) — forwarded to the FlatList so a screen with a
   *  search field above the grid (folders tab) can dismiss the keyboard on
   *  the first drag instead of letting it cover the last result rows. */
  keyboardDismissMode?: 'none' | 'on-drag' | 'interactive';
  style?: StyleProp<{ flex?: number }>;
  /** v4.1: partition the list into gallery-then-app-only groups with a
   * labeled full-width divider between them (folder detail view). The input
   * order inside each group is preserved (it comes from sortVideos). */
  separateAppOnly?: boolean;
  /** 8.2.0 — manual order: shows an up/down pair on every cell. Buttons
   *  only, never drag. Omitted outside the manual sort. */
  manualMove?: { onUp: (videoId: string) => void; onDown: (videoId: string) => void } | null;
};

/** One virtualized list item: a row of up to 3 cells, or the divider. */
type GridRow =
  | { kind: 'cells'; key: string; cells: VideoRow[] }
  | { kind: 'divider'; key: string; count: number };

type ThumbState = { uri: string | null; failed: boolean };

function ThumbCell({
  video,
  counts,
  selectable,
  selected,
  leaked,
  onMoveUp,
  onMoveDown,
}: {
  video: VideoRow;
  counts: Record<string, number>;
  selectable: boolean;
  selected: boolean;
  /** 8.2.0 — this app-only video's gallery original survived the delete. */
  leaked: boolean;
  /** 8.2.0 — manual order (both undefined outside the manual sort). */
  onMoveUp?: ((videoId: string) => void) | undefined;
  onMoveDown?: ((videoId: string) => void) | undefined;
}): React.JSX.Element {
  const [state, setState] = useState<ThumbState>({ uri: null, failed: false });
  const accent = useAccent();

  useEffect(() => {
    if (video.is_encrypted === 1) {
      return undefined; // encrypted rows show the lock placeholder, never a frame
    }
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
  }, [video.id, video.uri, video.is_encrypted]);

  const durationLabel = useMemo(() => formatClock(video.duration_ms), [video.duration_ms]);

  // G-07 (phase-5 audit) — the watched fraction must be read from the
  // STORE, not from the `video` prop. addWatchTime's surgical update swaps
  // the row inside the SAME Map reference (so screens selecting `s.videos`
  // never re-render), which left this cell holding a stale prop object — the
  // partial-progress bar only refreshed after some unrelated change. A
  // numeric per-id selector re-renders exactly THIS cell when its number
  // moves, with zero cost while scrolling.
  const watchedMs = useLibraryStore((s) => s.videos.get(video.id)?.watched_ms ?? video.watched_ms);

  // Phase 5 — watched-progress fraction (null = no bar).
  const progress = useMemo(
    () => watchedFraction(watchedMs, video.duration_ms),
    [watchedMs, video.duration_ms],
  );

  return (
    <View style={styles.cell}>
      {video.is_encrypted === 1 ? (
        <EncryptedThumb videoId={video.id} encUri={video.uri} />
      ) : state.uri ? (
        <Image source={{ uri: state.uri }} style={styles.thumb} resizeMode="cover" />
      ) : (
        <View style={styles.thumbPlaceholder}>
          {state.failed ? null : <ActivityIndicator size="small" color={colors.textSecondary} />}
        </View>
      )}
      {selectable ? (
        <View
          style={[styles.checkCircle, selected && { backgroundColor: accent, borderColor: accent }]}
        >
          {selected ? <Icon name="checkmark" size={16} color={colors.text} /> : null}
        </View>
      ) : video.is_seen === 0 ? (
        <View style={[styles.unseenDot, { backgroundColor: accent }]} />
      ) : null}
      {video.is_private === 1 && !selectable ? (
        // 8.2.0 — the shield turns AMBER when the original is still in the
        // phone gallery: the video is app-only, but another app can still see
        // it. The More sheet owns the fix (open the original, delete it).
        <View style={[styles.appOnlyPill, leaked && styles.appOnlyPillWarn]} pointerEvents="none">
          <Icon name="shield-checkmark" size={12} color={leaked ? tints.amber : accent} />
        </View>
      ) : null}
      {video.is_encrypted === 1 && !selectable ? (
        <View style={styles.encryptedPill} pointerEvents="none">
          <Icon name="lock-closed" size={11} color={colors.encrypted} />
        </View>
      ) : null}
      {onMoveUp && onMoveDown && !selectable ? (
        // 8.2.0 — manual order controls: two buttons, never a drag.
        <View style={styles.manualControls}>
          <Pressable
            style={styles.manualButton}
            onPress={() => onMoveUp(video.id)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={strings.manualMoveUp}
          >
            <Icon name="chevron-up" size={14} color={overlay.white} />
          </Pressable>
          <Pressable
            style={styles.manualButton}
            onPress={() => onMoveDown(video.id)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={strings.manualMoveDown}
          >
            <Icon name="chevron-down" size={14} color={overlay.white} />
          </Pressable>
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
          <Icon name="document-text" size={13} color={overlay.white} />
        </View>
      ) : null}
      {progress != null ? (
        <View style={styles.progressTrack} pointerEvents="none">
          <View
            style={[
              styles.progressFill,
              { width: `${Math.round(progress * 100)}%`, backgroundColor: accent },
            ]}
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
  leaked,
  onMoveUp,
  onMoveDown,
  onPress,
  onLongPress,
}: {
  video: VideoRow;
  counts: Record<string, number>;
  selectable: boolean;
  selected: boolean;
  leaked: boolean;
  onMoveUp?: ((videoId: string) => void) | undefined;
  onMoveDown?: ((videoId: string) => void) | undefined;
  onPress: (videoId: string) => void;
  onLongPress?: ((videoId: string) => void) | null;
}): React.JSX.Element {
  const label = video.custom_name ?? video.filename;
  return (
    <Pressable
      style={styles.cellWrap}
      onPress={() => onPress(video.id)}
      onLongPress={onLongPress ? () => onLongPress(video.id) : undefined}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={leaked ? `${label} — ${strings.appOnlyLeakBadgeA11y}` : label}
    >
      <ThumbCell
        video={video}
        counts={counts}
        selectable={selectable}
        selected={selected}
        leaked={leaked}
        onMoveUp={onMoveUp}
        onMoveDown={onMoveDown}
      />
    </Pressable>
  );
});

/** v4.1 — the full-width divider between the gallery and app-only groups. */
function AppOnlyDivider({ count }: { count: number }): React.JSX.Element {
  const accent = useAccent();
  return (
    <View style={styles.divider}>
      <View style={styles.dividerLine} />
      <View style={styles.dividerBadge}>
        <Icon name="shield-checkmark" size={14} color={accent} />
        <Text style={styles.dividerText}>{strings.appOnlySectionTitle}</Text>
        <Text style={[styles.dividerCount, { color: accentInk(accent) }]}>{count}</Text>
      </View>
      <View style={styles.dividerLine} />
    </View>
  );
}

export function VideoGrid({
  videos,
  commentCounts,
  onVideoPress,
  onVideoLongPress,
  selection,
  contentContainerStyle,
  refreshControl,
  keyboardShouldPersistTaps,
  keyboardDismissMode,
  style,
  separateAppOnly = false,
  manualMove = null,
}: VideoGridProps): React.JSX.Element {
  const selecting = selection?.active === true;
  // 8.2.0 — app-only videos whose gallery original survived (the leak
  // registry is hydrated at boot and rewritten by every media sync).
  const leaks = useLeakStore((s) => s.leaks);
  const leakIds = useMemo(() => new Set(leaks.map((l) => l.videoId)), [leaks]);

  // v4.1 — chunk into rows (of GRID_COLUMNS) so a full-width divider can sit
  // between the two groups. Keys come from the row's first video id, so a
  // selection toggle never re-keys the list (stable memo cells stay mounted).
  const rows = useMemo<GridRow[]>(() => {
    const { regular, appOnly } = separateAppOnly
      ? partitionAppOnly(videos)
      : { regular: videos, appOnly: [] as VideoRow[] };
    const out: GridRow[] = [];
    const pushRows = (list: VideoRow[], prefix: string): void => {
      for (let i = 0; i < list.length; i += GRID_COLUMNS) {
        out.push({
          kind: 'cells',
          key: `${prefix}:${list[i].id}`,
          cells: list.slice(i, i + GRID_COLUMNS),
        });
      }
    };
    pushRows(regular, 'r');
    if (separateAppOnly && regular.length > 0 && appOnly.length > 0) {
      out.push({ kind: 'divider', key: 'divider:app-only', count: appOnly.length });
    }
    pushRows(appOnly, 'a');
    return out;
  }, [videos, separateAppOnly]);

  const renderRow = useCallback(
    ({ item }: { item: GridRow }) => {
      if (item.kind === 'divider') {
        return <AppOnlyDivider count={item.count} />;
      }
      return (
        <View style={styles.row}>
          {item.cells.map((video) => (
            <GridCell
              key={video.id}
              video={video}
              counts={commentCounts}
              selectable={selecting}
              selected={selecting && selection ? selection.isSelected(video.id) : false}
              leaked={leakIds.has(video.id)}
              onMoveUp={manualMove?.onUp}
              onMoveDown={manualMove?.onDown}
              onPress={selecting && selection ? selection.onToggle : onVideoPress}
              onLongPress={onVideoLongPress}
            />
          ))}
        </View>
      );
    },
    [selecting, selection, onVideoPress, onVideoLongPress, commentCounts, leakIds, manualMove],
  );

  const keyExtractor = useCallback((item: GridRow) => item.key, []);

  return (
    <FlatList
      style={style}
      data={rows}
      keyExtractor={keyExtractor}
      renderItem={renderRow}
      // v4.1: single-column list of rows; counts are ROWS now (3 cells
      // each): ~9 rows cover the viewport + scroll-ahead, matching the old
      // 30-cell (10-row) window.
      initialNumToRender={9}
      maxToRenderPerBatch={5}
      windowSize={5}
      updateCellsBatchingPeriod={40}
      removeClippedSubviews
      contentContainerStyle={contentContainerStyle}
      refreshControl={refreshControl ?? undefined}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      keyboardDismissMode={keyboardDismissMode}
      showsVerticalScrollIndicator={false}
    />
  );
}

const CELL_GAP = 2;

const styles = StyleSheet.create({
  row: {
    // Each row carries its own gutter so the FlatList content container stays
    // caller-owned (padding from contentContainerStyle, gap here).
    flexDirection: 'row',
    marginHorizontal: -CELL_GAP / 2,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg,
    marginHorizontal: -CELL_GAP / 2,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  dividerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  dividerText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
  dividerCount: {
    fontFamily: fonts.bold,
    fontSize: fontSizes.sm,
  },
  cellWrap: {
    // Inside a row View: every cell keeps an equal flex share.
    flex: 1 / GRID_COLUMNS,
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
    color: overlay.white,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    textShadowColor: overlay.shadowText,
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
    borderColor: overlay.ring,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: overlay.dim,
  },
  encryptedPill: {
    position: 'absolute',
    top: spacing.xs,
    right: spacing.xs + 12 + 22 + 4,
    width: 22,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.encryptedBg,
  },
  appOnlyPill: {
    // v6.6 — moved OFF the top-center (it sat on faces in portrait 9:14
    // thumbs) to the top-end corner, beside the unseen dot; hidden while
    // selecting because the check-circle owns that corner.
    position: 'absolute',
    top: spacing.xs,
    right: spacing.xs + 12,
    width: 22,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: overlay.dimStrong,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: overlay.ringSoft,
  },
  /** 8.2.0 — manual-order up/down pair, above the heart at the bottom end. */
  manualControls: {
    position: 'absolute',
    right: spacing.xs,
    bottom: spacing.xs + 18,
    gap: 2,
  },
  manualButton: {
    width: 24,
    height: 20,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: overlay.dimStrong,
  },
  /** 8.2.0 — the warning variant: the original is still in the gallery. */
  appOnlyPillWarn: {
    borderColor: tints.amber,
    borderWidth: 1,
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
    backgroundColor: overlay.ringSoft,
  },
  progressFill: {
    height: '100%',
  },
});
