import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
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
import { colors, fonts, fontSizes, radius, spacing, withAlpha } from '@/ui/theme';

/**
 * Settings — v3.0 REDESIGN: the page used to be ONE endless scroll with ten
 * sections; it is now a short index of tappable groups. Each row opens its
 * own sub-page (/settings/[group]) with the settings that belong together,
 * so nothing is more than one tap deep and the main page fits one screen.
 *
 * Kept here: the groups index + تعليقاتي (single row) + حول (version).
 *
 * v3.1 — a live «إحصائيات المكتبة» block on top: total videos, app-only
 * (خاص بالتطبيق) count and hidden-folder count, visible without digging
 * into any sub-page. The selectors return PRIMITIVES (numbers), so the O(n)
 * scan over a huge library re-renders nothing unless a count actually moved.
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
      contentContainerStyle={{
        paddingTop: insets.top + 12,
        paddingBottom: 24 + 58 + insets.bottom,
      }}
    >
      <Text style={styles.header}>{strings.settingsTitle}</Text>

      {/* ── v3.6: live library counts as a colorful stat strip (total /
          app-only / hidden) — one glance instead of three rows ── */}
      <Text style={styles.sectionTitle}>{strings.libraryStatsSection}</Text>
      <View style={styles.statsRow}>
        <StatCard
          icon="videocam-outline"
          tint="#22D3EE"
          value={totalCount}
          unit={strings.videosCount}
        />
        <StatCard
          icon="shield-checkmark-outline"
          tint="#34D399"
          value={appOnlyCount}
          unit={strings.appOnlyCountLabel}
        />
        <StatCard
          icon="eye-off-outline"
          tint="#FBBF24"
          value={hiddenCount}
          unit={strings.hiddenCountLabel}
        />
      </View>

      {/* ── groups index: one row per section, tap to open its sub-page ── */}
      <SettingsSection title={strings.settingsGroupsSection}>
        <SettingRow
          icon="play-circle-outline"
          label={strings.playbackSection}
          hint={strings.playbackGroupHint}
          variant="action"
          onPress={() => router.push('/settings/playback')}
        />
        <SettingRow
          icon="color-palette-outline"
          label={strings.settingsAppearance}
          hint={strings.appearanceGroupHint}
          variant="action"
          onPress={() => router.push('/settings/appearance')}
        />
        <SettingRow
          icon="hand-left-outline"
          label={strings.gesturesSection}
          hint={strings.gesturesGroupHint}
          variant="action"
          onPress={() => router.push('/settings/gestures')}
        />
        <SettingRow
          icon="shield-checkmark-outline"
          label={strings.privacySecurity}
          hint={strings.privacyGroupHint}
          variant="action"
          onPress={() => router.push('/settings/privacy')}
        />
        <SettingRow
          icon="folder-open-outline"
          label={strings.librarySection}
          hint={strings.libraryGroupHint}
          variant="action"
          onPress={() => router.push('/settings/library')}
        />
        <SettingRow
          icon="cloud-download-outline"
          label={strings.downloadSection}
          hint={strings.downloadGroupHint}
          variant="action"
          onPress={() => router.push('/settings/download')}
        />
        <SettingRow
          icon="server-outline"
          label={strings.dataSection}
          hint={strings.dataGroupHint}
          variant="action"
          onPress={() => router.push('/settings/data')}
        />
        <SettingRow
          icon="chatbubbles-outline"
          label={strings.myCommentsSection}
          hint={strings.commentsGroupHint}
          variant="action"
          onPress={() => router.push('/comments-history')}
          last
        />
      </SettingsSection>

      {/* ── حول ─────────────────────────────────────────────────── */}
      <SettingsSection title={strings.aboutSection}>
        <SettingRow
          icon="information-circle-outline"
          label={`${strings.appName} — ${strings.versionLabel} ${aboutVersion}`}
        />
        {/* v5.6 — the shareable diagnostic log was reachable only from the
            crash screen; a row here lets the user send it for ANY issue. */}
        <SettingRow
          icon="bug-outline"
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

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 28,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  sectionTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.xl,
  },
  statCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    gap: 6,
    paddingVertical: spacing.md,
  },
  statChip: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
  },
  statUnit: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    textAlign: 'center',
  },
});

/** v3.6 — one tile of the library stats strip. */
function StatCard({
  icon,
  tint,
  value,
  unit,
}: {
  icon: IconName;
  tint: string;
  value: number;
  unit: string;
}): React.JSX.Element {
  return (
    <View style={styles.statCard}>
      <View style={[styles.statChip, { backgroundColor: withAlpha(tint, 0.16) }]}>
        <Icon name={icon} size={18} color={tint} />
      </View>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statUnit} numberOfLines={1}>
        {unit}
      </Text>
    </View>
  );
}
