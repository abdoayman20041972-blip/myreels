import { Pressable, StyleSheet, Text, View } from 'react-native';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';

/**
 * First-launch permission screen (plan 5.1): Arabic explanation that the app
 * reads videos only, then requests video permission.
 */
type PermissionScreenProps = {
  onRequest: () => void;
  onOpenSettings: () => void;
  denied: boolean;
};

export function PermissionScreen({
  onRequest,
  onOpenSettings,
  denied,
}: PermissionScreenProps): React.JSX.Element {
  const accent = useAccent();
  return (
    <View style={styles.container}>
      <Text style={styles.title}>{strings.appName}</Text>
      <Text style={styles.body}>{strings.permissionExplain}</Text>
      {denied ? (
        <>
          <Text style={styles.deniedTitle}>{strings.permissionDeniedTitle}</Text>
          <Text style={styles.body}>{strings.permissionDeniedBody}</Text>
          <Pressable style={[styles.button, { backgroundColor: accent }]} onPress={onOpenSettings}>
            <Text style={styles.buttonText}>{strings.openSettings}</Text>
          </Pressable>
        </>
      ) : (
        <Pressable style={[styles.button, { backgroundColor: accent }]} onPress={onRequest}>
          <Text style={styles.buttonText}>{strings.allowVideos}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xxl,
    gap: spacing.lg,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 28,
  },
  body: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    textAlign: 'center',
    // v6.8.2 — pinned 24 → relative 1.6× the font size.
    lineHeight: fontSizes.md * 1.6,
  },
  deniedTitle: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
  },
  button: {
    borderRadius: radius.card,
    paddingHorizontal: spacing.xxl,
    minHeight: 52,
    justifyContent: 'center',
    marginTop: spacing.md,
  },
  buttonText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
  },
});
