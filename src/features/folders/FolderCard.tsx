import { Pressable, StyleSheet, Text, View } from 'react-native';
import { IconChip } from '@/ui/IconChip';
import type { IconName } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, radius, softShadow, spacing, withAlpha } from '@/ui/theme';
import type { FolderCounts } from '@/state/libraryStore';
import { pluralizeCount, type CountForms } from '@/domain/arabicPlural';

/**
 * Folder card — v3.6 gave each variant a TINT; v6.2 (radical pass) turns the
 * tint into a full VISUAL LANGUAGE: a soft tinted GLOW band washes the top
 * of the card behind the icon chip (every folder reads as its own color at
 * a glance), the card grew to the 20dp radius + the signature soft shadow,
 * and the unseen badge floats on the chip's corner.
 *
 * Variants: folder / all / liked / hidden / images / files
 * (v3.5 vaults — the count unit says صورة/ملف instead of فيديو). v2.6
 * removed the separate «الفيديوهات الخاصة» folder — app-only is a
 * per-video badge now. v6.0 removed the downloads folder with the feature.
 * v6.5.3 — the subtitle follows Arabic number rules via pluralizeCount:
 * «فيديو واحد» / «فيديوهان» / «3 فيديوهات» / «11 فيديو».
 * v6.6 — the unseen badge carries its own label («447 جديد») so it can never
 * be mistaken for a second, conflicting count.
 * v6.8.1 — the HIDDEN variant shows NO count anywhere: no subtitle, no
 * badge, nothing in the accessibility label (the folder's content size is
 * nobody's business from the outside).
 * v6.8.2 — the icon square is the shared <IconChip> (follows «شكل خلفيات
 * الأيقونات»), and the card's fixed 122dp height became a MINIMUM: the
 * four switchable font families carry different line boxes, so a tall
 * family (Almarai/Readex) can grow the card instead of clipping the
 * subtitle — the single-line texts also drop Android's font padding.
 */
type FolderCardVariant = 'folder' | 'all' | 'liked' | 'hidden' | 'images' | 'files';

const TINTS: Record<FolderCardVariant, string> = {
  all: '#22D3EE',
  liked: '#F472B6',
  hidden: '#FBBF24',
  images: '#A78BFA',
  files: '#60A5FA',
  folder: '#FF3B5C', // replaced by the live accent at render time
};

const ICONS: Record<FolderCardVariant, IconName> = {
  liked: 'heart',
  all: 'film',
  hidden: 'lock-closed',
  images: 'images',
  files: 'folder-open',
  folder: 'folder',
};

type FolderCardProps = {
  title: string;
  counts: FolderCounts;
  variant?: FolderCardVariant;
  /** Counted-noun forms for the subtitle (defaults to فيديو forms). */
  countForms?: CountForms;
  onPress: () => void;
};

export function FolderCard({
  title,
  counts,
  variant = 'folder',
  countForms,
  onPress,
}: FolderCardProps): React.JSX.Element {
  const accent = useAccent();
  const tint = variant === 'folder' ? accent : TINTS[variant];
  const forms = countForms ?? strings.videosCountForms;
  // v6.8.1 — the hidden variant is count-free (see header note).
  const showCount = variant !== 'hidden';
  const countLabel = showCount ? pluralizeCount(counts.total, forms) : '';
  // v6.6 — the badge now SAYS what it counts («447 جديد»): two naked numbers
  // (badge 447 vs «454 فيديو» below) read like a counting error, not as
  // unseen-vs-total. The label disambiguates in one glance.
  const unseenLabel = `${counts.unseen} ${strings.folderBadgeNew}`;
  return (
    <Pressable
      style={({ pressed }) => [
        styles.card,
        { borderColor: withAlpha(tint, pressed ? 0.55 : 0.18) },
        pressed && styles.cardPressed,
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}${showCount ? `: ${countLabel}` : ''}${
        counts.unseen > 0 ? ` · ${unseenLabel}` : ''
      }`}
    >
      {/* v6.2 — the tinted glow band behind the icon. */}
      <View style={[styles.glowBand, { backgroundColor: withAlpha(tint, 0.10) }]} />
      <View style={styles.topRow}>
        {/* v6.8.2 — the shared IconChip: follows «شكل خلفيات الأيقونات» and
            caps its glyph at ~60% of the 42dp side under the large scale. */}
        <IconChip name={ICONS[variant]} size={22} side={42} tint={tint} iconColor={tint} />
        {counts.unseen > 0 ? (
          <View style={[styles.badge, { backgroundColor: tint }]}>
            <Text style={styles.badgeText}>{unseenLabel}</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      {showCount ? (
        <Text style={[styles.subtitle, { color: withAlpha(tint, 0.9) }]} numberOfLines={1}>
          {countLabel}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    // v6.8.2 — height → minHeight: the card GROWS if the selected font
    // family's line boxes need more room (font swap used to clip titles).
    minHeight: 122,
    justifyContent: 'space-between',
    overflow: 'hidden',
    ...softShadow,
  },
  /** v6.2 — the tinted wash at the top of the card. */
  glowBand: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 58,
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
    includeFontPadding: false,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
    includeFontPadding: false,
  },
  subtitle: {
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    includeFontPadding: false,
  },
});
