import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';
import type { FolderCounts } from '@/state/libraryStore';

/**
 * Folder card (v2.1 polish): fixed height, accent-tinted icon, unseen badge
 * on the top-START corner, 1-line title + count line. Variants: folder / all /
 * liked / hidden / private / downloads (v2.5 icon language for the app-only
 * folders — shield for «الفيديوهات الخاصة», download arrow for التنزيلات).
 */
type FolderCardProps = {
  title: string;
  counts: FolderCounts;
  variant?: 'folder' | 'all' | 'liked' | 'hidden' | 'private' | 'downloads';
  onPress: () => void;
};

export function FolderCard({
  title,
  counts,
  variant = 'folder',
  onPress,
}: FolderCardProps): React.JSX.Element {
  const accent = useAccent();
  const iconName =
    variant === 'liked'
      ? 'heart'
      : variant === 'all'
        ? 'film'
        : variant === 'hidden'
          ? 'lock-closed'
          : variant === 'private'
            ? 'shield-checkmark'
            : variant === 'downloads'
              ? 'download'
              : 'folder';
  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      onPress={onPress}
      accessibilityLabel={`${title}: ${counts.total} ${strings.videosCount}`}
    >
      <View style={styles.iconRow}>
        <Icon name={iconName} size={26} color={accent} />
        {counts.unseen > 0 ? (
          <View style={[styles.badge, { backgroundColor: accent }]}>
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
    height: 108, // consistent height across all cards
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  cardPressed: {
    backgroundColor: colors.elevated,
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  badge: {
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
