import type { PropsWithChildren } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';

/**
 * v2.1 — settings section: small title ABOVE the card (not inside it),
 * card = surface, radius 16, hairline border, overflow hidden.
 */
export function SettingsSection({
  title,
  children,
}: PropsWithChildren<{ title: string }>): React.JSX.Element {
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{title}</Text>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  title: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: 13,
    marginHorizontal: spacing.lg,
    marginBottom: 8,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
});
