import { useEffect } from 'react';
import { DecoyGuard } from '@/features/security/DecoyGuard';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PlaybackGroup } from '@/features/settings/groups/PlaybackGroup';
import { AppearanceGroup } from '@/features/settings/groups/AppearanceGroup';
import { GesturesGroup } from '@/features/settings/groups/GesturesGroup';
import { DecoyPrivacyGroup } from '@/features/settings/groups/DecoyPrivacyGroup';
import { useDecoyStore } from '@/state/decoyStore';
import { PrivacyBiometricGate } from '@/features/security/PrivacyBiometricGate';
import { PrivacyGroup } from '@/features/settings/groups/PrivacyGroup';
import { LibraryGroup } from '@/features/settings/groups/LibraryGroup';
import { DataGroup } from '@/features/settings/groups/DataGroup';
import { StatsGroup } from '@/features/settings/groups/StatsGroup';
import { SearchGroup } from '@/features/settings/groups/SearchGroup';
import { AboutGroup } from '@/features/settings/groups/AboutGroup';
import { Icon, type IconName } from '@/ui/Icon';
import { IconChip } from '@/ui/IconChip';
import { strings } from '@/ui/strings.ar';
import {
  colors,
  fonts,
  fontSizes,
  hitTarget,
  spacing,
  tints,
} from '@/ui/theme';

/**
 * v3.0 — settings SUB-PAGE shell. v6.2 RADICAL REDESIGN: the page opens with
 * a big tinted icon chip + title on a soft gradient band (every group owns
 * its hue — the hub tile it came from), and the body floats in cards below.
 * v6.8.1 — the one-line description under the title retired with the
 * settings-wide hint purge: the header is the back key + chip + title.
 * Unknown ids (stale deep link) bounce back to the settings tab.
 */

/** A decoy session gets its own decoy-only security page, never the real one. */
function PrivacyRoute(): React.JSX.Element {
  const decoy = useDecoyStore((s) => s.active);
  return decoy ? (
    <DecoyPrivacyGroup />
  ) : (
    <DecoyGuard>
      <PrivacyBiometricGate>
        <PrivacyGroup />
      </PrivacyBiometricGate>
    </DecoyGuard>
  );
}

const GROUPS = {
  playback: {
    title: strings.playbackSection,
    icon: 'play-circle-outline' as IconName,
    tint: tints.cyan,
    render: () => <PlaybackGroup />,
  },
  stats: {
    title: strings.watchStatsSection,
    icon: 'bar-chart-outline' as IconName,
    tint: tints.violet,
    render: () => <StatsGroup />,
  },
  appearance: {
    title: strings.settingsAppearance,
    icon: 'color-palette-outline' as IconName,
    tint: tints.pink,
    render: () => <AppearanceGroup />,
  },
  search: {
    title: strings.searchSection,
    icon: 'search' as IconName,
    tint: tints.cyan,
    render: () => <SearchGroup />,
  },
  gestures: {
    title: strings.gesturesSection,
    icon: 'hand-left-outline' as IconName,
    tint: tints.amber,
    render: () => <GesturesGroup />,
  },
  privacy: {
    title: strings.privacySecurity,
    icon: 'shield-checkmark-outline' as IconName,
    tint: tints.green,
    render: () => <PrivacyRoute />,
  },
  library: {
    title: strings.librarySection,
    icon: 'folder-open-outline' as IconName,
    tint: tints.blue,
    render: () => <LibraryGroup />,
  },
  data: {
    title: strings.dataSection,
    icon: 'server-outline' as IconName,
    tint: tints.red,
    render: () => <DataGroup />,
  },
  // v6.10.2 (S-01) — the real About page: identity card + privacy
  // promises + license, under the same header and back key as every
  // other group (/settings/about works via deep link too).
  about: {
    title: strings.aboutPageTitle,
    icon: 'information-circle-outline' as IconName,
    tint: tints.blue,
    render: () => <AboutGroup />,
  },
} as const;

type SettingsGroupId = keyof typeof GROUPS;

export default function SettingsGroupScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ group?: string | string[] }>();
  // v6.10.2 (S-02) — two hardening fixes on the param check:
  // 1. `group in GROUPS` walked the WHOLE prototype chain, so inherited
  //    keys like /settings/toString or /settings/constructor passed the
  //    check and crashed at `entry.render()` (Object.prototype.toString).
  //    Object.hasOwn() looks at OWN keys only — and is native in Hermes.
  // 2. useLocalSearchParams can hand back a string[] for repeated params;
  //    only a real single string can be a group id.
  const rawGroup = Array.isArray(params.group) ? params.group[0] : params.group;
  const known = typeof rawGroup === 'string' && Object.hasOwn(GROUPS, rawGroup);
  const group = known ? (rawGroup as SettingsGroupId) : undefined;

  // Stale deep link / bad param: back to the settings tab.
  useEffect(() => {
    if (!known) {
      router.replace('/(tabs)/settings');
    }
  }, [known, router]);

  if (!group) {
    return <View style={styles.root} />;
  }

  const entry = GROUPS[group];

  // v6.10.2 (S-02) — a deep link / hard reload can leave NOTHING to go
  // back to; router.back() then strands the user on a dead page. Fall
  // back to replacing with the settings tab.
  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/settings');
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.sm }]}>
      {/* v6.2 — the branded page header: back key, tinted icon chip, title
          and the one-line description. */}
      <View style={styles.headerCard}>
        <Pressable
          onPress={handleBack}
          style={styles.backButton}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={strings.backToSettings}
        >
          {/* v6.6 — RTL back chevron: points RIGHT (›) toward the start edge
              where the user came FROM; < was reading as "enter a sub-page". */}
          <Icon name="chevron-forward" size={26} color={colors.text} />
        </Pressable>
        <IconChip name={entry.icon} size={24} side={46} tint={entry.tint} />
        <View style={styles.headerInfo}>
          <Text style={styles.title} numberOfLines={1}>
            {entry.title}
          </Text>
        </View>
      </View>
      {/* v6.10.2 (S-06) — the 78dp tab-bar term is GONE from this padding:
          the sub-page renders ABOVE the tab stack (no bottom bar), so the
          old 32+78+insets left a large dead scroll zone under short screens
          (gestures / data). The groups' own bottom breathing room is the
          xxl (32dp) + safe inset now. */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: spacing.xxl + insets.bottom,
        }}
      >
        {entry.render()}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  backButton: {
    width: hitTarget,
    height: hitTarget,
    // v6.8.2 — marginLeft → marginStart (direction-correct optical nudge).
    marginStart: -spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerInfo: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
    // Deep-audit P2-1 — the header title's line box must not depend on the
    // font padding (it shifted the header's rhythm).
    includeFontPadding: false,
  },
});
