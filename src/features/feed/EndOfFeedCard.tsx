import { Pressable, StyleSheet, Text, View } from 'react-native';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { playerColors as colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';

/**
 * End-of-feed card: message, Start over (new seed), Back (plan 5.5).
 * v5.6 — `onBack` is optional: the HOME tab has nothing to go back to, so
 * the button is hidden there instead of rendering a dead control.
 */
type EndOfFeedCardProps = {
  onStartOver: () => void;
  onBack?: (() => void) | null;
};

export function EndOfFeedCard({ onStartOver, onBack }: EndOfFeedCardProps): React.JSX.Element {
  const accent = useAccent();
  return (
    <View style={styles.container}>
      <Text style={styles.title}>{strings.endOfFeed}</Text>
      <Pressable style={[styles.primaryButton, { backgroundColor: accent }]} onPress={onStartOver} accessibilityRole="button" accessibilityLabel={strings.startOver}>
        <Text style={styles.primaryText}>{strings.startOver}</Text>
      </Pressable>
      {onBack ? (
        <Pressable style={styles.secondaryButton} onPress={onBack} accessibilityRole="button" accessibilityLabel={strings.back}>
          <Text style={styles.secondaryText}>{strings.back}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    padding: spacing.xl,
    backgroundColor: colors.background,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
    textAlign: 'center',
  },
  primaryButton: {
    borderRadius: radius.card,
    paddingHorizontal: spacing.xxl,
    minHeight: 48,
    justifyContent: 'center',
  },
  secondaryButton: {
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    paddingHorizontal: spacing.xxl,
    minHeight: 48,
    justifyContent: 'center',
  },
  primaryText: {
    color: colors.onAccent,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
  },
  secondaryText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  emptyText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
    textAlign: 'center',
  },
});

/** Empty-state card used when a scope has no videos at all. v6.0 — an
 * optional action button (the home feed offers a one-tap library rescan
 * instead of sending the user digging through tabs). */
export function EmptyScopeCard({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}): React.JSX.Element {
  return (
    <View style={styles.container}>
      <Text style={styles.emptyText}>{message}</Text>
      {actionLabel != null && onAction != null ? (
        <Pressable
          style={styles.secondaryButton}
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
        >
          <Text style={styles.secondaryText}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
