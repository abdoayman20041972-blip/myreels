import { useCallback, useEffect, useState } from 'react';
import { isDecoySession } from '@/state/decoyStore';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { openDatabase } from '@/data/db';
import { getWatchAggregatesSince } from '@/data/videosRepo';
import { pluralizeCount } from '@/domain/arabicPlural';
import {
  buildStats,
  formatWatchDuration,
  weekWindow,
  type WatchStats,
} from '@/domain/watchStats';
import { useLibraryStore } from '@/state/libraryStore';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, radius, spacing, tints, withAlpha } from '@/ui/theme';

/**
 * v6.1 — «إحصائيات المشاهدة».
 *
 * Reads the append-only watch_events table (written by the feed's watch
 * tracker) and renders:
 * - headline numbers for the last 7 days (watch time, videos, sessions),
 * - the same numbers all-time,
 * - top folders by watch time with share bars,
 * - top videos with play counts.
 *
 * Pull-to-refresh became a REFRESH KEY beside the «الإجمالي الكلي» caption
 * in v6.10.2 (S-06): the [group] shell already wraps every body in ONE
 * ScrollView — the nested vertical ScrollView here fought it on Android
 * (jumpy gestures, double bottom padding) and the RefreshControl inside
 * the nested scroller was unreliable, so the refresh action moved to a
 * plain, always-reachable button.
 */
export function StatsGroup(): React.JSX.Element {
  const folders = useLibraryStore((s) => s.folders);
  const [weekly, setWeekly] = useState<WatchStats | null>(null);
  const [allTime, setAllTime] = useState<WatchStats | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const db = await openDatabase();
      const { since } = weekWindow(Date.now());
      const [weekRows, everRows] = await Promise.all([
        getWatchAggregatesSince(db, since),
        getWatchAggregatesSince(db, 0),
      ]);
      // Prompt 5: a decoy session never counts watch time of hidden videos.
      const known = useLibraryStore.getState().videos;
      const keep = <T extends { video_id: string }>(rows: T[]): T[] =>
        isDecoySession() ? rows.filter((r) => known.has(r.video_id)) : rows;
      setWeekly(buildStats(keep(weekRows)));
      setAllTime(buildStats(keep(everRows)));
    } catch {
      setWeekly(buildStats([]));
      setAllTime(buildStats([]));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const folderName = (id: string): string => folders.get(id)?.display_name ?? id;

  return (
    <View style={styles.content}>
      {loading && weekly == null ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      ) : null}

      {weekly ? (
        <>
          {/* v6.5.2 — the headline row is now the ALL-TIME total (the card
              the user actually reads it as). The old bottom «الإجمالي الكلي»
              section repeated the same three numbers and is gone.
              v6.10.2 (S-06) — the refresh key sits beside the caption (the
              nested ScrollView + RefreshControl is retired). */}
          <View style={styles.captionRow}>
            <Text style={styles.headlineCaption}>{strings.statsAllTime}</Text>
            <Pressable
              onPress={() => void load()}
              disabled={loading}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={strings.statsRefresh}
              accessibilityState={{ busy: loading }}
              style={styles.refreshKey}
            >
              {loading ? (
                <ActivityIndicator size="small" color={colors.textSecondary} />
              ) : (
                <Icon name="refresh" size={16} color={colors.textSecondary} />
              )}
            </Pressable>
          </View>
          <View style={styles.headlineRow}>
            <HeadlineCard
              tint={tints.violet}
              label={strings.statsTotalWatchTime}
              value={formatWatchDuration(allTime ? allTime.totalMs : 0)}
            />
            <HeadlineCard
              tint={tints.cyan}
              label={strings.statsVideosWatched}
              value={String(allTime ? allTime.videosWatched : 0)}
            />
            <HeadlineCard
              tint={tints.green}
              label={strings.statsSessions}
              value={String(allTime ? allTime.sessions : 0)}
            />
          </View>

          {/* v6.10.2 (S-07) — all-time data with an EMPTY last-7-days window
              used to blank BOTH weekly lists with no explanation (the empty
              state was keyed to allTime === 0 only, so this middle case fell
              through to a near-empty screen). Say it plainly. */}
          {allTime && allTime.totalMs > 0 && weekly && weekly.totalMs === 0 ? (
            <View style={styles.weeklyEmpty}>
              <Text style={styles.weeklyEmptyTitle}>{strings.statsWeeklyEmptyTitle}</Text>
              <Text style={styles.weeklyEmptyBody}>{strings.statsWeeklyEmptyBody}</Text>
            </View>
          ) : null}
        </>
      ) : null}

      {weekly && weekly.totalMs > 0 ? (
        <Section title={strings.statsTopFoldersWeekly}>
          {weekly.topFolders.map((f, i) => (
            <ShareBar
              key={f.folder_id}
              rank={i + 1}
              label={folderName(f.folder_id)}
              value={formatWatchDuration(f.total_ms)}
              share={f.share}
              tint={TINT_CYCLE[i % TINT_CYCLE.length]}
            />
          ))}
        </Section>
      ) : null}

      {weekly && weekly.totalMs > 0 ? (
        <Section title={strings.statsTopVideosWeekly}>
          {weekly.topVideos.map((v, i) => (
            <View key={v.video_id} style={styles.videoRow}>
              <View style={[styles.rankChip, { backgroundColor: withAlpha(TINT_CYCLE[(i + 1) % TINT_CYCLE.length], 0.16) }]}>
                <Text style={[styles.rankText, { color: TINT_CYCLE[(i + 1) % TINT_CYCLE.length] }]}>
                  {i + 1}
                </Text>
              </View>
              <View style={styles.videoInfo}>
                <Text style={styles.videoName} numberOfLines={1}>
                  {v.display}
                </Text>
                <Text style={styles.videoMeta}>{folderName(v.folder_id)}</Text>
              </View>
              <View style={styles.videoNumbers}>
                <Text style={styles.videoTime}>{formatWatchDuration(v.total_ms)}</Text>
                {/* v6.5.3 — «8 مرات تشغيل» per Arabic number rules instead of
                    the old glued «8 تشغيل». */}
                <Text style={styles.videoPlays}>
                  {pluralizeCount(v.plays, strings.playsCountForms)}
                </Text>
              </View>
            </View>
          ))}
        </Section>
      ) : null}

      {/* v6.5.2 — the bottom «الإجمالي الكلي» section is REMOVED: it
          duplicated the headline card above (same three numbers) and the
          user asked for a single total card at the top. */}

      {allTime && allTime.totalMs === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>{strings.statsEmptyTitle}</Text>
          <Text style={styles.emptyBody}>{strings.statsEmptyBody}</Text>
        </View>
      ) : null}
    </View>
  );
}

const TINT_CYCLE = [tints.violet, tints.cyan, tints.green, tints.amber, tints.pink] as const;

function Section({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {children}
    </View>
  );
}

function HeadlineCard({
  tint,
  label,
  value,
}: {
  tint: string;
  label: string;
  value: string;
}): React.JSX.Element {
  return (
    <View style={styles.headlineCard}>
      <View style={[styles.headlineDot, { backgroundColor: tint }]} />
      {/* v6.10.2 (S-07) — md (15) + minimumFontScale 0.75: the old lg (17)
          with no floor let adjustsFontSizeToFit shave the last Arabic
          glyph («45 د 57 ث» rendered as «45 د 57») on third-width cards. */}
      <Text
        style={styles.headlineValue}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
      >
        {value}
      </Text>
      <Text style={styles.headlineLabel} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

function ShareBar({
  rank,
  label,
  value,
  share,
  tint,
}: {
  rank: number;
  label: string;
  value: string;
  share: number;
  tint: string;
}): React.JSX.Element {
  return (
    <View style={styles.shareRow}>
      <Text style={styles.shareRank}>{rank}</Text>
      <View style={styles.shareBody}>
        <View style={styles.shareHeadRow}>
          <Text style={styles.shareLabel} numberOfLines={1}>
            {label}
          </Text>
          <Text style={styles.shareValue}>{value}</Text>
        </View>
        <View style={styles.shareTrack}>
          <View
            style={[
              styles.shareFill,
              { width: `${Math.max(4, Math.round(share * 100))}%`, backgroundColor: tint },
            ]}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.lg,
    gap: spacing.md,
    // v6.10.2 (S-06) — the [group] shell's ScrollView owns the bottom
    // clearance (xxl + safe inset) now; the old +58 here doubled it.
  },
  loading: {
    padding: spacing.xl,
    alignItems: 'center',
  },
  /** v6.10.2 (S-06) — caption + refresh key on one line. */
  captionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 28,
  },
  refreshKey: {
    padding: spacing.xs,
    borderRadius: radius.pill,
  },
  headlineCaption: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xs,
  },
  headlineRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  headlineCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    gap: 4,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
  },
  headlineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  headlineValue: {
    color: colors.text,
    fontFamily: fonts.bold,
    // v6.10.2 (S-07) — lg→md: room for «45 د 57 ث» on a third-width card
    // before the fit-to-scale shrink even kicks in.
    fontSize: fontSizes.md,
    // v6.5.3 — the durations are Arabic now («16 د 54 ث»); RTL lets the
    // number-then-unit chunks read in their natural Arabic order.
    direction: 'rtl',
  },
  headlineLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    textAlign: 'center',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  cardTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
  },
  shareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  shareRank: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: fontSizes.sm,
    width: 16,
    textAlign: 'center',
  },
  shareBody: {
    flex: 1,
    gap: 6,
  },
  shareHeadRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  shareLabel: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    flexShrink: 1,
  },
  shareValue: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    direction: 'rtl',
  },
  shareTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.elevated,
    overflow: 'hidden',
  },
  shareFill: {
    height: '100%',
    borderRadius: 3,
  },
  videoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rankChip: {
    // v6.8.2 — height → minHeight (+horizontal padding): the rank number
    // can grow with the family's line boxes instead of clipping.
    minWidth: 30,
    minHeight: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  rankText: {
    fontFamily: fonts.bold,
    fontSize: fontSizes.sm,
    includeFontPadding: false,
  },
  videoInfo: {
    flex: 1,
    gap: 2,
  },
  videoName: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    includeFontPadding: false,
  },
  videoMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    includeFontPadding: false,
  },
  videoNumbers: {
    alignItems: 'flex-end',
    gap: 2,
  },
  videoTime: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.sm,
    direction: 'rtl',
  },
  videoPlays: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
  },
  empty: {
    alignItems: 'center',
    padding: spacing.xxl,
    gap: spacing.sm,
  },
  /** v6.10.2 (S-07) — the light notice card for "all-time yes, this week
   *  no" (NOT the heavy empty state — the user HAS data). */
  weeklyEmpty: {
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.lg,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  weeklyEmptyTitle: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  weeklyEmptyBody: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    textAlign: 'center',
    lineHeight: fontSizes.sm * 1.5,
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
    // v6.8.2 — pinned 22 → relative 1.5× the font size.
    lineHeight: fontSizes.md * 1.5,
  },
});
