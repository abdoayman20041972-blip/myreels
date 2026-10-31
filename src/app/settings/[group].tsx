import { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PlaybackGroup } from '@/features/settings/groups/PlaybackGroup';
import { AppearanceGroup } from '@/features/settings/groups/AppearanceGroup';
import { GesturesGroup } from '@/features/settings/groups/GesturesGroup';
import { PrivacyGroup } from '@/features/settings/groups/PrivacyGroup';
import { LibraryGroup } from '@/features/settings/groups/LibraryGroup';
import { DownloadGroup } from '@/features/settings/groups/DownloadGroup';
import { DataGroup } from '@/features/settings/groups/DataGroup';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, spacing } from '@/ui/theme';

/**
 * v3.0 — settings SUB-PAGE. The main settings tab became a short list of
 * group entries; tapping one lands here with the shared shell (back button,
 * page title, scrolling body) and the matching group component.
 *
 * Unknown ids (stale deep link) bounce back to the settings tab.
 */

const GROUPS = {
  playback: { title: strings.playbackSection, render: () => <PlaybackGroup /> },
  appearance: { title: strings.settingsAppearance, render: () => <AppearanceGroup /> },
  gestures: { title: strings.gesturesSection, render: () => <GesturesGroup /> },
  privacy: { title: strings.privacySecurity, render: () => <PrivacyGroup /> },
  library: { title: strings.librarySection, render: () => <LibraryGroup /> },
  download: { title: strings.downloadSection, render: () => <DownloadGroup /> },
  data: { title: strings.dataSection, render: () => <DataGroup /> },
} as const;

export type SettingsGroupId = keyof typeof GROUPS;

export const SETTINGS_GROUP_IDS = Object.keys(GROUPS) as SettingsGroupId[];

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
    <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.headerRow}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backButton}
          hitSlop={10}
          accessibilityLabel={strings.backToSettings}
        >
          <Icon name="chevron-back" size={28} color={colors.text} />
        </Pressable>
        <View style={styles.headerInfo}>
          <Text style={styles.title} numberOfLines={1}>
            {entry.title}
          </Text>
        </View>
      </View>
      <ScrollView
        contentContainerStyle={{
          paddingBottom: 24 + 58 + insets.bottom,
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
});
