import { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PlaybackGroup } from '@/features/settings/groups/PlaybackGroup';
import { AppearanceGroup } from '@/features/settings/groups/AppearanceGroup';
import { GesturesGroup } from '@/features/settings/groups/GesturesGroup';
import { PrivacyGroup } from '@/features/settings/groups/PrivacyGroup';
import { LibraryGroup } from '@/features/settings/groups/LibraryGroup';
import { DataGroup } from '@/features/settings/groups/DataGroup';
import { StatsGroup } from '@/features/settings/groups/StatsGroup';
import { SearchGroup } from '@/features/settings/groups/SearchGroup';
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
 * a big tinted icon chip + title + one-line description on a soft gradient
 * band (every group owns its hue — the hub tile it came from), and the body
 * floats in cards below. Unknown ids (stale deep link) bounce back to the
 * settings tab.
 */

const GROUPS = {
  playback: {
    title: strings.playbackSection,
    desc: strings.playbackGroupHint,
    icon: 'play-circle-outline' as IconName,
    tint: tints.cyan,
    render: () => <PlaybackGroup />,
  },
  stats: {
    title: strings.watchStatsSection,
    desc: strings.watchStatsGroupHint,
    icon: 'bar-chart-outline' as IconName,
    tint: tints.violet,
    render: () => <StatsGroup />,
  },
  appearance: {
    title: strings.settingsAppearance,
    desc: strings.appearanceGroupHint,
    icon: 'color-palette-outline' as IconName,
    tint: tints.pink,
    render: () => <AppearanceGroup />,
  },
  search: {
    title: strings.searchSection,
    desc: strings.searchGroupHint,
    icon: 'search' as IconName,
    tint: tints.cyan,
    render: () => <SearchGroup />,
  },
  gestures: {
    title: strings.gesturesSection,
    desc: strings.gesturesGroupHint,
    icon: 'hand-left-outline' as IconName,
    tint: tints.amber,
    render: () => <GesturesGroup />,
  },
  privacy: {
    title: strings.privacySecurity,
    desc: strings.privacyGroupHint,
    icon: 'shield-checkmark-outline' as IconName,
    tint: tints.green,
    render: () => <PrivacyGroup />,
  },
  library: {
    title: strings.librarySection,
    desc: strings.libraryGroupHint,
    icon: 'folder-open-outline' as IconName,
    tint: tints.blue,
    render: () => <LibraryGroup />,
  },
  data: {
    title: strings.dataSection,
    desc: strings.dataGroupHint,
    icon: 'server-outline' as IconName,
    tint: tints.red,
    render: () => <DataGroup />,
  },
} as const;

type SettingsGroupId = keyof typeof GROUPS;

export default function SettingsGroupScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ group: string }>();
  const group = params.group as SettingsGroupId | undefined;
  const known = group != null && group in GROUPS;

  // Stale deep link / bad param: back to the settings tab.
  useEffect(() => {
    if (!known) {
      router.replace('/(tabs)/settings');
    }
  }, [known, router]);

  if (!known || !group) {
    return <View style={styles.root} />;
  }

  const entry = GROUPS[group];

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.sm }]}>
      {/* v6.2 — the branded page header: back key, tinted icon chip, title
          and the one-line description. */}
      <View style={styles.headerCard}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backButton}
          hitSlop={10}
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
          {entry.desc ? (
            <Text style={styles.desc} numberOfLines={2}>
              {entry.desc}
            </Text>
          ) : null}
        </View>
      </View>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: 32 + 78 + insets.bottom,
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
    marginLeft: -spacing.md, // visually align the glyph, keep the 48dp target
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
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
  },
  desc: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    lineHeight: 15,
  },
});
