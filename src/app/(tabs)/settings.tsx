import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { useLibraryStore } from '@/state/libraryStore';
import { useUiStore } from '@/state/uiStore';
import { shareErrorLog } from '@/ui/errorLog';
import { strings } from '@/ui/strings.ar';
import { Icon, type IconName } from '@/ui/Icon';
import { IconChip } from '@/ui/IconChip';
import {
  brandGradient,
  colors,
  fonts,
  fontSizes,
  radius,
  softShadow,
  spacing,
  tints,
} from '@/ui/theme';

/**
 * Settings — v6.2 RADICAL REDESIGN (the v6.1 pass only recolored rows; the
 * user wanted a structural change, so the structure moved):
 *
 * - a full-bleed GRADIENT hero (the brand ramp) carrying the app mark, the
 *   name and a version chip,
 * - the live library counts as glass cards sitting ON the gradient's tail,
 * - the groups index as a TWO-COLUMN TILE GRID (dashboard style) — big
 *   tinted icon chips, title + hint, elevation, press feedback — instead of
 *   the endless single-column list,
 * - the about/diagnostics block as cards at the bottom.
 *
 * v3.1 kept: live library counts via primitive selectors (an O(n) scan over
 * a huge library re-renders nothing unless a count moved).
 */
export default function SettingsTab() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const showToast = useUiStore((s) => s.showToast);
  // v5.6 — read the version eagerly in the state initializer: the old
  // effect flashed «1.0.0» for one frame before Constants resolved.
  const [aboutVersion] = useState(() => Constants.expoConfig?.version ?? '1.0.0');

  // v3.1 — live library counts (missing rows are not videos anyone can watch).
  const totalCount = useLibraryStore((s) => {
    let total = 0;
    for (const v of s.videos.values()) {
      if (v.is_missing === 0) {
        total += 1;
      }
    }
    return total;
  });
  const appOnlyCount = useLibraryStore((s) => {
    let total = 0;
    for (const v of s.videos.values()) {
      if (v.is_missing === 0 && v.is_private === 1) {
        total += 1;
      }
    }
    return total;
  });
  const hiddenCount = useLibraryStore((s) => {
    let total = 0;
    for (const v of s.videos.values()) {
      if (v.is_missing === 0 && v.is_hidden === 1) {
        total += 1;
      }
    }
    return total;
  });

  return (
    <ScrollView
      style={styles.root}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        /* v6.5.2 — decisive clearance under the floating tab bar: the old
           32+78+insets still let the bottom tiles sit cut in half behind it
           on the reported device. */
        paddingBottom: insets.bottom + 160,
      }}
    >
      {/* ── v6.2 — gradient hero: the brand ramp, full bleed ── */}
      <View style={[styles.heroWrap, { paddingTop: insets.top + 18 }]}>
        <LinearGradient
          colors={[...brandGradient]}
          start={{ x: 0.05, y: 0 }}
          end={{ x: 0.95, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        {/* Depth: a dark veil so the white type always reads. */}
        <LinearGradient
          colors={['rgba(7,7,12,0.42)', 'rgba(7,7,12,0.16)', 'rgba(7,7,12,0.72)']}
          style={StyleSheet.absoluteFill}
        />
        {/* v6.7 — BALANCED HERO: the [mark + name] group is CENTERED as one
            unit, the version chip centers on the title's own axis (directly
            under «My Reels», not flush against the card edge), and the R mark
            shrank 58→46dp at 0.92 opacity so the name — not the glyph —
            leads the card. */}
        <View style={styles.heroRow}>
          <Image
            source={require('@/assets/images/splash-icon.png')}
            style={styles.heroMark}
            resizeMode="contain"
          />
          <View style={styles.heroText}>
            <Text style={styles.heroTitle}>{strings.appName}</Text>
            <View style={styles.versionChip}>
              <Text style={styles.versionChipText}>
                {strings.versionLabel} {aboutVersion}
              </Text>
            </View>
          </View>
        </View>

        {/* Live library counts — glass cards straddling the gradient tail. */}
        <View style={styles.statsRow}>
          <GlassStat
            icon="videocam-outline"
            value={totalCount}
            unit={strings.videosCount}
          />
          <GlassStat
            icon="shield-checkmark-outline"
            value={appOnlyCount}
            unit={strings.appOnlyCountLabel}
          />
          <GlassStat
            icon="eye-off-outline"
            value={hiddenCount}
            unit={strings.hiddenCountLabel}
          />
        </View>
      </View>

      {/* ── groups index: a two-column tile grid, one tap deep ──
       *
       * v6.5 — RESTRUCTURED (the «إعادة هيكلة للإعدادات» request): tiles
       * ordered by how often a user actually reaches for them — playback
       * first, then the appearance/customization hub, the NEW search group,
       * privacy, gestures, library, stats, data. Comments stays a row-tile
       * at the tail. */}
      <Text style={styles.sectionTitle}>{strings.settingsGroupsSection}</Text>
      <View style={styles.grid}>
        <Tile
          icon="play-circle-outline"
          tint={tints.cyan}
          label={strings.playbackSection}
          hint={strings.playbackGroupHint}
          onPress={() => router.push('/settings/playback')}
        />
        <Tile
          icon="color-palette-outline"
          tint={tints.pink}
          label={strings.settingsAppearance}
          hint={strings.appearanceGroupHint}
          onPress={() => router.push('/settings/appearance')}
        />
        <Tile
          icon="search"
          tint={tints.cyan}
          label={strings.searchSection}
          hint={strings.searchGroupHint}
          onPress={() => router.push('/settings/search')}
        />
        <Tile
          icon="shield-checkmark-outline"
          tint={tints.green}
          label={strings.privacySecurity}
          hint={strings.privacyGroupHint}
          onPress={() => router.push('/settings/privacy')}
        />
        <Tile
          icon="hand-left-outline"
          tint={tints.amber}
          label={strings.gesturesSection}
          hint={strings.gesturesGroupHint}
          onPress={() => router.push('/settings/gestures')}
        />
        <Tile
          icon="folder-open-outline"
          tint={tints.blue}
          label={strings.librarySection}
          hint={strings.libraryGroupHint}
          onPress={() => router.push('/settings/library')}
        />
        <Tile
          icon="bar-chart-outline"
          tint={tints.violet}
          label={strings.watchStatsSection}
          hint={strings.watchStatsGroupHint}
          onPress={() => router.push('/settings/stats')}
        />
        <Tile
          icon="server-outline"
          tint={tints.red}
          label={strings.dataSection}
          hint={strings.dataGroupHint}
          onPress={() => router.push('/settings/data')}
        />
        <Tile
          icon="chatbubbles-outline"
          tint={tints.pink}
          label={strings.myCommentsSection}
          hint={strings.commentsGroupHint}
          onPress={() => router.push('/comments-history')}
        />
      </View>

      {/* ── حول ───────────────────────────────────────────────────
       * v6.5.2 — the version row is GONE from here: it duplicated the hero
       * chip verbatim («6.5.0» twice on one screen). The hero version chip
       * at the top is now the single place the build number appears. */}
      <SettingsSection title={strings.aboutSection}>
        {/* v5.6 — the shareable diagnostic log was reachable only from the
            crash screen; a row here lets the user send it for ANY issue. */}
        <SettingRow
          icon="bug-outline"
          tint={tints.amber}
          label={strings.sendErrorLog}
          variant="action"
          onPress={() => {
            void shareErrorLog().then((ok) => {
              if (!ok) {
                showToast(strings.errorLogEmptyToast);
              }
            });
          }}
          last
        />
      </SettingsSection>
    </ScrollView>
  );
}

/** v6.2 — one glass stat card on the hero gradient. */
function GlassStat({
  icon,
  value,
  unit,
}: {
  icon: IconName;
  value: number;
  unit: string;
}): React.JSX.Element {
  return (
    <View style={styles.glassCard}>
      <Icon name={icon} size={17} color="#FFFFFF" />
      <Text style={styles.glassValue}>{value}</Text>
      <Text style={styles.glassUnit} numberOfLines={1}>
        {unit}
      </Text>
    </View>
  );
}

/** v6.2 — one dashboard tile of the groups grid. */
function Tile({
  icon,
  tint,
  label,
  hint,
  onPress,
}: {
  icon: IconName;
  tint: string;
  label: string;
  hint: string;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Pressable
      style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {/* v6.5 — the shared IconChip follows the «شكل خلفيات الأيقونات»
          appearance setting. */}
      <IconChip name={icon} size={23} side={44} tint={tint} />
      <Text style={styles.tileLabel} numberOfLines={1}>
        {label}
      </Text>
      <Text style={styles.tileHint} numberOfLines={2}>
        {hint}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  // ── hero ──
  heroWrap: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    borderRadius: radius.card + 6,
    overflow: 'hidden',
    paddingBottom: spacing.md,
    ...softShadow,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    // v6.7 — the mark + name group centers as a whole: a balanced,
    // symmetric hero instead of everything hugging the start edge.
    justifyContent: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
  },
  heroMark: {
    // v6.7 — 58→46dp, softer corner, a hair less opaque: the R reads as
    // the quiet brand mark beside the name, not a co-title.
    width: 46,
    height: 46,
    borderRadius: 14,
    opacity: 0.92,
  },
  heroText: {
    // v6.7 — no flex:1 (the group centers) and children CENTER on one
    // axis: the version chip lands exactly under the «My Reels» title.
    alignItems: 'center',
    gap: 6,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontFamily: fonts.bold,
    fontSize: 27,
    letterSpacing: 0.2,
    textAlign: 'center',
  },
  versionChip: {
    backgroundColor: 'rgba(7,7,12,0.45)',
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.25)',
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  versionChipText: {
    color: 'rgba(255,255,255,0.92)',
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  glassCard: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
    borderRadius: radius.tile,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
    backgroundColor: 'rgba(7,7,12,0.38)',
    paddingVertical: spacing.md,
    paddingHorizontal: 4,
  },
  glassValue: {
    color: '#FFFFFF',
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
  },
  glassUnit: {
    color: 'rgba(255,255,255,0.85)',
    fontFamily: fonts.semiBold,
    fontSize: 10,
    textAlign: 'center',
  },
  // ── tile grid ──
  sectionTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    paddingHorizontal: spacing.lg,
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
  },
  tile: {
    width: '47%',
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.tile,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
    ...softShadow,
  },
  tilePressed: {
    backgroundColor: colors.elevated,
    transform: [{ scale: 0.98 }],
  },
  tileIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileLabel: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
  },
  tileHint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    lineHeight: 15,
    minHeight: 30,
  },
});
