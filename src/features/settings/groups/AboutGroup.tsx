import { Image, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, radius, softShadow, spacing, tints, withAlpha } from '@/ui/theme';

/**
 * «عن التطبيق» — /settings/about.
 *
 * v7.0.0 — rewritten in plain words: the identity card (mark, name, what the
 * app is for, version + build), who made it, and two honest privacy lines.
 * The marketing-style promise cards, the license row and the duplicated
 * error-log row are gone (the log is sent from the settings tab alone).
 */
export function AboutGroup(): React.JSX.Element {
  // 8.1.2 — L15: the fallbacks were frozen numbers from an old release
  // («7.1.9» / 61), so a pathological read would have shown a version this
  // app never had. A neutral dash is honest; a stale version is not.
  const version = Constants.expoConfig?.version ?? '—';
  const build = Constants.expoConfig?.android?.versionCode ?? '—';

  return (
    <>
      {/* ── identity card ── */}
      <View style={styles.identityCard}>
        <Image
          source={require('@/assets/images/splash-icon.png')}
          style={styles.mark}
          resizeMode="contain"
        />
        <Text style={styles.appName}>{strings.appName}</Text>
        <Text style={styles.description}>{strings.aboutDescription}</Text>
        <View style={styles.versionRow}>
          <Text style={styles.versionText}>
            {strings.versionLabel} {version}
          </Text>
          <View style={styles.versionDot} />
          <Text style={styles.versionText}>
            {strings.buildLabel} {build}
          </Text>
        </View>
      </View>

      {/* ── who made it ── */}
      <SettingsSection title={strings.aboutDeveloperSection}>
        <SettingRow
          icon="person-outline"
          tint={tints.violet}
          label={strings.aboutDeveloperName}
          hint={strings.aboutDeveloperRole}
          last
        />
      </SettingsSection>

      {/* ── privacy, in two plain lines ── */}
      <SettingsSection title={strings.privacySecurity}>
        <SettingRow
          icon="cloud-offline-outline"
          tint={tints.green}
          label={strings.aboutOfflineTitle}
          hint={strings.aboutOfflineHint}
        />
        <SettingRow
          icon="lock-closed-outline"
          tint={tints.cyan}
          label={strings.aboutLocalTitle}
          hint={strings.aboutLocalHint}
          last
        />
      </SettingsSection>

      <Text style={styles.footer}>{strings.aboutFooter}</Text>
    </>
  );
}

const styles = StyleSheet.create({
  identityCard: {
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...softShadow,
  },
  mark: {
    width: 72,
    height: 72,
    borderRadius: 20,
    // The brand ramp glows faintly behind the card's border for identity.
    shadowColor: withAlpha(colors.text, 0.9),
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 14,
    elevation: 8,
  },
  appName: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
    // The Latin name keeps its LTR reading order inside the RTL page.
    direction: 'ltr',
  },
  description: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    textAlign: 'center',
    lineHeight: fontSizes.md * 1.5,
  },
  versionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  versionText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
  },
  versionDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.textTertiary,
  },
  footer: {
    color: colors.textTertiary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    textAlign: 'center',
    marginTop: spacing.lg,
    marginBottom: spacing.md,
  },
});
