import type { PropsWithChildren } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts, radius, softShadow, spacing } from '@/ui/theme';

/**
 * v2.1 — settings section: small title ABOVE the card (not inside it).
 * v6.2 — RADICAL REDESIGN: the title got a TINT DOT, the card grew to the
 * 20dp radius, picked up the raised surface and the signature soft shadow,
 * so sections float on the page instead of lying flat on it.
 */
export function SettingsSection({
  title,
  children,
}: PropsWithChildren<{ title?: string }>): React.JSX.Element {
  return (
    <View style={styles.wrap}>
      {/* v7.0.0 — the title is optional: a card whose rows already say what
          it is (the «عن التطبيق» row) needs no heading repeating it. */}
      {title ? (
        <View style={styles.titleRow}>
          <View style={styles.titleDot} />
          <Text style={styles.title}>{title}</Text>
        </View>
      ) : null}
      <View style={styles.card}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.lg,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginStart: spacing.sm,
    marginBottom: spacing.sm,
  },
  titleDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.textTertiary,
  },
  title: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
    ...softShadow,
  },
});
