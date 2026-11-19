import { Image, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { useUiStore } from '@/state/uiStore';
import { shareErrorLog } from '@/ui/errorLog';
import { strings } from '@/ui/strings.ar';
import { brandGradient, colors, fonts, fontSizes, radius, softShadow, spacing, tints, withAlpha } from '@/ui/theme';

/**
 * v6.10.2 (S-01) — the real «حول التطبيق» page (/settings/about).
 *
 * Before this, the settings tab's «حول التطبيق» section held ONE row
 * («إرسال سجل الأخطاء») and nothing else: no identity card, no version /
 * build numbers (versionCode), no privacy statement, no license. The page
 * owns all four now:
 *
 * - an identity card (the splash mark, the name, version + build number
 *   straight from expoConfig, and a one-line description),
 * - the privacy promises the app actually keeps (offline 100%, no ads /
 *   analytics / tracking, data stays local with cloud backup disabled),
 * - the license & support card with the shareable diagnostic log.
 */
export function AboutGroup(): React.JSX.Element {
  const showToast = useUiStore((s) => s.showToast);
  // The pinned fallbacks mirror the shipped app.json (6.10.1 / versionCode 29)
  // for the pathological case where Constants is unavailable.
  const version = Constants.expoConfig?.version ?? '6.10.1';
  const build = Constants.expoConfig?.android?.versionCode ?? 29;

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

      {/* ── privacy promises (all true of this app) ── */}
      <SettingsSection title={strings.privacySecurity}>
        <SettingRow
          icon="cloud-offline-outline"
          tint={tints.green}
          label={strings.aboutOfflineTitle}
          hint={strings.aboutOfflineHint}
        />
        <SettingRow
          icon="eye-off-outline"
          tint={tints.cyan}
          label={strings.aboutNoAdsTitle}
          hint={strings.aboutNoAdsHint}
        />
        <SettingRow
          icon="lock-closed-outline"
          tint={tints.violet}
          label={strings.aboutLocalTitle}
          hint={strings.aboutLocalHint}
          last
        />
      </SettingsSection>

      {/* ── license & support ── */}
      <SettingsSection title={strings.aboutLicenseSection}>
        <SettingRow
          icon="document-text-outline"
          tint={tints.blue}
          label={strings.aboutLicenseRow}
          hint={strings.aboutLicenseHint}
        />
        <SettingRow
          icon="bug-outline"
          tint={tints.amber}
          label={strings.sendErrorLog}
          variant="action"
          onPress={() => {
            // v6.10.2 (S-11) — three outcomes: only a truly EMPTY log says
            // «لا يوجد سجل»; a failed share says so honestly.
            void shareErrorLog().then((result) => {
              if (result === 'empty') {
                showToast(strings.errorLogEmptyToast);
              } else if (result === 'unavailable') {
                showToast(strings.errorLogShareFailedToast);
              }
            });
          }}
          last
        />
      </SettingsSection>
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
    shadowColor: withAlpha(brandGradient[0], 0.9),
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
});
