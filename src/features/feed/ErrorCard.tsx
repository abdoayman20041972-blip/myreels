import { Pressable, StyleSheet, Text, View } from 'react-native';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { playerColors as colors, fonts, fontSizes, radius, spacing, absoluteFill } from '@/ui/theme';

/**
 * Dark error card when a video fails to load: skip (next) + retry (plan 6.2).
 * Never crashes, never auto-deletes anything.
 */
type ErrorCardProps = {
  onSkip: () => void;
  onRetry: () => void;
  /** The encrypted file is gone from the disk: say so and offer removal. */
  lost?: boolean;
  onRemove?: () => void;
  /** v7.2.1 — short technical reason (encrypted videos): one screenshot of
   *  the card says why playback failed, no log sharing needed. */
  detail?: string;
};

export function ErrorCard({
  onSkip,
  onRetry,
  lost = false,
  onRemove,
  detail,
}: ErrorCardProps): React.JSX.Element {
  const accent = useAccent();
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{lost ? strings.lostEncryptedVideo : strings.playError}</Text>
      {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      <View style={styles.row}>
        <Pressable style={styles.secondaryButton} onPress={onSkip} accessibilityLabel={strings.skip}>
          <Text style={styles.secondaryText}>{strings.skip}</Text>
        </Pressable>
        {lost && onRemove ? (
          <Pressable style={[styles.primaryButton, { backgroundColor: accent }]} onPress={onRemove} accessibilityLabel={strings.removeLostVideo}>
            <Text style={styles.primaryText}>{strings.removeLostVideo}</Text>
          </Pressable>
        ) : (
          <Pressable style={[styles.primaryButton, { backgroundColor: accent }]} onPress={onRetry} accessibilityLabel={strings.retry}>
            <Text style={styles.primaryText}>{strings.retry}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    ...absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    padding: spacing.xl,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
    textAlign: 'center',
  },
  detail: {
    color: colors.text,
    opacity: 0.7,
    fontSize: 11,
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  secondaryButton: {
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    paddingHorizontal: spacing.xl,
    minHeight: 48,
    justifyContent: 'center',
  },
  primaryButton: {
    borderRadius: radius.card,
    paddingHorizontal: spacing.xl,
    minHeight: 48,
    justifyContent: 'center',
  },
  secondaryText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  primaryText: {
    color: colors.onAccent,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
  },
});
