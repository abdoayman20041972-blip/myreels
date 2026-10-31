import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, spacing } from '@/ui/theme';

/**
 * Settings — v3.0 REDESIGN: the page used to be ONE endless scroll with ten
 * sections; it is now a short index of tappable groups. Each row opens its
 * own sub-page (/settings/[group]) with the settings that belong together,
 * so nothing is more than one tap deep and the main page fits one screen.
 *
 * Kept here: the groups index + تعليقاتي (single row) + حول (version).
 */
export default function SettingsTab() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [aboutVersion, setAboutVersion] = useState('1.0.0');

  useEffect(() => {
    const v = Constants.expoConfig?.version ?? '1.0.0';
    setAboutVersion(v);
  }, []);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={{
        paddingTop: insets.top + 12,
        paddingBottom: 24 + 58 + insets.bottom,
      }}
    >
      <Text style={styles.header}>{strings.settingsTitle}</Text>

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
});
