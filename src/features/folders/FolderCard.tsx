import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon, type IconName } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, radius, spacing, withAlpha } from '@/ui/theme';
import type { FolderCounts } from '@/state/libraryStore';

/**
 * Folder card — v3.6 REDESIGN (the "main board" polish).
 *
 * Each variant now owns a TINT (all=cyan, liked=pink, hidden=amber,
 * downloads=green, images=violet, files=blue, plain folders=the accent):
 * the icon sits in a tinted rounded chip, the unseen badge floats on the
 * chip's corner, and the pressed state tints the border too — the grid
 * reads as a colorful board instead of a wall of identical grey cards.
 *
 * Variants: folder / all / liked / hidden / downloads / images / files
 * (v3.5 vaults — the count unit says صورة/ملف instead of فيديو). v2.6
 * removed the separate «الفيديوهات الخاصة» folder — app-only is a
 * per-video badge now.
 */
type FolderCardVariant = 'folder' | 'all' | 'liked' | 'hidden' | 'downloads' | 'images' | 'files';

const TINTS: Record<FolderCardVariant, string> = {
  all: '#22D3EE',
  liked: '#F472B6',
  hidden: '#FBBF24',
  downloads: '#34D399',
  images: '#A78BFA',
  files: '#60A5FA',
  folder: '#FF3B5C', // replaced by the live accent at render time
};

const ICONS: Record<FolderCardVariant, IconName> = {
  liked: 'heart',
  all: 'film',
  hidden: 'lock-closed',
  downloads: 'download',
  images: 'images',
  files: 'folder-open',
  folder: 'folder',
};

type FolderCardProps = {
  title: string;
  counts: FolderCounts;
  variant?: FolderCardVariant;
  /** Overrides the count unit (defaults to فيديو). */
  countUnit?: string;
  onPress: () => void;
};

export function FolderCard({
  title,
  counts,
  variant = 'folder',
  countUnit,
  onPress,
}: FolderCardProps): React.JSX.Element {
  const accent = useAccent();
  const tint = variant === 'folder' ? accent : TINTS[variant];
  const unit = countUnit ?? strings.videosCount;
  return (
    <Pressable
      style={({ pressed }) => [
        styles.card,
        { borderColor: withAlpha(tint, pressed ? 0.55 : 0.16) },
        pressed && styles.cardPressed,
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${counts.total} ${unit}`}
    >
      <View style={styles.topRow}>
        <View style={[styles.iconChip, { backgroundColor: withAlpha(tint, 0.16) }]}>
          <Icon name={ICONS[variant]} size={22} color={tint} />
        </View>
        {counts.unseen > 0 ? (
          <View style={[styles.badge, { backgroundColor: tint }]}>
            <Text style={styles.badgeText}>{counts.unseen}</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      <Text style={[styles.subtitle, { color: withAlpha(tint, 0.9) }]} numberOfLines={1}>
        {counts.total} {unit}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    height: 116,
    justifyContent: 'space-between',
  },
  cardPressed: {
    backgroundColor: colors.elevated,
    transform: [{ scale: 0.985 }],
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
  },
  iconChip: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    borderRadius: radius.pill,
    minWidth: 24,
    paddingHorizontal: 7,
    paddingVertical: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#0B0B0F',
    fontFamily: fonts.bold,
    fontSize: fontSizes.xs,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  subtitle: {
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
});
