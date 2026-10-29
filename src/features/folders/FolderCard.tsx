import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';
import type { FolderCounts } from '@/state/libraryStore';

/**
 * Folder card (plan 6.3): display name, total count, unseen badge.
 */
type FolderCardProps = {
  title: string;
  counts: FolderCounts;
  variant?: 'folder' | 'all' | 'liked';
  onPress: () => void;
};

export function FolderCard({
  title,
  counts,
  variant = 'folder',
  onPress,
}: FolderCardProps): React.JSX.Element {
  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      onPress={onPress}
      accessibilityLabel={`${title}: ${counts.total} ${strings.videosCount}`}
    >
      <View style={styles.iconRow}>
        <Icon
          name={variant === 'liked' ? 'heart' : variant === 'all' ? 'film' : 'folder'}
          size={26}
          color={variant === 'liked' ? colors.accent : colors.textSecondary}
        />
        {counts.unseen > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{counts.unseen}</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      <Text style={styles.subtitle}>
        {counts.total} {strings.videosCount}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.lg,
    minHeight: 108,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  cardPressed: {
    backgroundColor: colors.elevated,
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  badge: {
    backgroundColor: colors.accent,
    borderRadius: radius.pill,
    minWidth: 24,
    paddingHorizontal: 6,
    paddingVertical: 2,
    alignItems: 'center',
  },
  badgeText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xs,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    marginTop: 2,
  },
});
