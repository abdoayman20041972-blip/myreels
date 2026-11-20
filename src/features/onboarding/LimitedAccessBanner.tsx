import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';
import { presentPermissionsPicker, readVideoPermission } from '@/services/permissions';
import { syncLibrary } from '@/services/mediaSync';

/**
 * Android 14 partial-access banner (plan 5.1): expand the selection.
 */
export function LimitedAccessBanner(): React.JSX.Element | null {
  const [visible, setVisible] = useState(true);
  if (!visible) {
    return null;
  }
  return (
    <View style={styles.banner}>
      <Text style={styles.text}>{strings.limitedAccessBanner}</Text>
      <Pressable
        style={styles.button}
        onPress={() => {
          void (async () => {
            const ok = await presentPermissionsPicker();
            if (ok) {
              await readVideoPermission();
              setVisible(false);
              // G-06 (phase-5 audit) — the freshly granted videos must reach
              // the library NOW: the AppState listener skips focus re-syncs
              // within 30s of the last completed one, so without an explicit
              // manual sync the new picks only appeared after an app restart
              // or a manual pull-to-refresh. syncLibrary is mutex-guarded —
              // a concurrent run simply schedules one follow-up.
              void syncLibrary({ manual: true });
            }
          })();
        }}
        accessibilityLabel={strings.expandAccess}
      >
        <Text style={styles.buttonText}>{strings.expandAccess}</Text>
      </Pressable>
      <Pressable onPress={() => setVisible(false)} hitSlop={8}>
        <Text style={styles.close}>{strings.close}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 40,
    backgroundColor: colors.elevated,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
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
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  buttonText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
  close: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
  },
});
