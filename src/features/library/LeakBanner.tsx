import { appAlert } from '@/ui/appDialog';
import { useEffect } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLeakStore } from '@/state/leakStore';
import { strings } from '@/ui/strings.ar';
import { useUiStore } from '@/state/uiStore';
import { colors, fonts, fontSizes, radius, spacing, tints } from '@/ui/theme';

/**
 * v3.2 — gallery-leak warning banner (Folders tab).
 *
 * Some "خاص بالتطبيق" / hidden videos still have their ORIGINAL alive in the
 * phone gallery (a batch delete that silently failed on an older build —
 * exactly what showed up in Google Photos). The banner states the count and
 * offers a one-tap fix: delete the exposed originals through the VERIFIED
 * deleteFromGallery (a single system dialog for the whole batch).
 */
export function LeakBanner(): React.JSX.Element | null {
  const leaks = useLeakStore((s) => s.leaks);
  const hydrated = useLeakStore((s) => s.hydrated);
  const fixing = useLeakStore((s) => s.fixing);
  const hydrate = useLeakStore((s) => s.hydrate);
  const fixLeaks = useLeakStore((s) => s.fixLeaks);
  const showToast = useUiStore((s) => s.showToast);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  if (!hydrated || leaks.length === 0) {
    return null;
  }

  const runFix = (): void => {
    appAlert(
      strings.leakFixTitle,
      strings.leakFixBody.replace('%1', String(leaks.length)),
      [
        { text: strings.cancel, style: 'cancel' },
        {
          text: strings.ok,
          onPress: () => {
            void fixLeaks().then((outcome) => {
              if (outcome.status === 'ok' && outcome.fixed > 0) {
                showToast(
                  strings.leakFixedToast.replace('%1', String(outcome.fixed)),
                );
              } else if (outcome.status === 'denied') {
                showToast(strings.leakFixDeniedToast);
              } else if (outcome.status === 'no-permission') {
                showToast(strings.bulkNoPermissionToast);
              } else if (outcome.status === 'error') {
                showToast(strings.deleteFailedToast);
              }
            });
          },
        },
      ],
    );
  };

  return (
    <View style={styles.banner}>
      <View style={styles.iconWrap}>
        <Text style={styles.icon}>⚠</Text>
      </View>
      <Text style={styles.text}>
        {strings.leakBannerText.replace('%1', String(leaks.length))}
      </Text>
      <Pressable
        style={[styles.button, fixing && styles.buttonBusy]}
        onPress={runFix}
        disabled={fixing}
        accessibilityLabel={strings.leakFixButton}
      >
        {fixing ? (
          <ActivityIndicator size="small" color={colors.text} />
        ) : (
          <Text style={styles.buttonText}>{strings.leakFixButton}</Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tints.amber,
    padding: spacing.md,
    marginBottom: spacing.md,
    marginHorizontal: spacing.lg,
  },
  iconWrap: {
    width: 30,
    alignItems: 'center',
  },
  icon: {
    color: tints.amber,
    fontSize: fontSizes.lg,
  },
  text: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
  button: {
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    minHeight: 40,
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  buttonBusy: {
    opacity: 0.6,
  },
  buttonText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.sm,
  },
});
