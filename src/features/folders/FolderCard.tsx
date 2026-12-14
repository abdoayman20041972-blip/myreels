import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/ui/Icon';
import { FolderCover } from '@/features/folders/FolderCover';
import type { VideoRow } from '@/data/types';
import { IconChip } from '@/ui/IconChip';
import type { IconName } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, radius, softShadow, spacing } from '@/ui/theme';
import type { FolderCounts } from '@/state/libraryStore';
import { pluralizeCount, type CountForms } from '@/domain/arabicPlural';

/**
 * Folder card — v3.6 gave each variant a TINT; v6.2 (radical pass) turns the
 * tint into a full VISUAL LANGUAGE: a soft tinted GLOW band washes the top
 * of the card behind the icon chip (every folder reads as its own color at
 * a glance), the card grew to the 20dp radius + the signature soft shadow,
 * and the unseen badge floats on the chip's corner.
 *
 * Variants: folder / all / liked / hidden / images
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
 * a font with a tall line box can
 * grow the card instead of clipping the
 * subtitle — the single-line texts also drop Android's font padding.
 */
type FolderCardVariant = 'folder' | 'all' | 'liked' | 'hidden' | 'images' | 'encrypted';

/** Folder icons wear the ink only: one color for every card. */
const TINTS: Record<FolderCardVariant, string> = {
  all: colors.text,
  liked: colors.text,
  hidden: colors.text,
  images: colors.text,
  encrypted: colors.text,
  folder: colors.text,
};

const ICONS: Record<FolderCardVariant, IconName> = {
  liked: 'heart',
  all: 'film',
  hidden: 'lock-closed',
  images: 'images',
  encrypted: 'lock-closed',
  folder: 'folder',
};

type FolderCardProps = {
  title: string;
  counts: FolderCounts;
  variant?: FolderCardVariant;
  /** Counted-noun forms for the subtitle (defaults to فيديو forms). */
  countForms?: CountForms;
  /** Up to 3 newest videos: shown as the cover (real folders only). */
  previews?: VideoRow[];
  onPress: () => void;
  /** 8.2.0 — the card's own three-dots menu (rename), top-left corner. */
  onMenuPress?: (() => void) | null;
};

export function FolderCard({
  title,
  counts,
  variant = 'folder',
  countForms,
  previews,
  onPress,
  onMenuPress,
}: FolderCardProps): React.JSX.Element {
  const tint = TINTS[variant];
  const forms = countForms ?? strings.videosCountForms;
  // v6.8.1 — the hidden variant is count-free (see header note).
  const showCount = variant !== 'hidden';
  const countLabel = showCount ? pluralizeCount(counts.total, forms) : '';
  // One number only: the total in the subtitle. The unseen badge was a second,
  // conflicting-looking count and is gone.
  return (
    <Pressable
      style={({ pressed }) => [
        styles.card,
        variant === 'hidden' && styles.cardHidden,
        { borderColor: pressed ? colors.borderStrong : colors.border },
        pressed && styles.cardPressed,
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}${showCount ? `: ${countLabel}` : ''}`}
    >
      {variant === 'folder' && previews ? <FolderCover previews={previews} /> : null}
      {/* 8.2.0 — the ⋮ lives ON the card (his request: rename where he sees
          the folder, not in Settings). It is its own Pressable with a hitSlop,
          so a tap on it can never open the folder. */}
      {onMenuPress ? (
        <Pressable
          style={styles.menuButton}
          onPress={onMenuPress}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={`${strings.renameFolder}: ${title}`}
        >
          <Icon name="ellipsis-vertical" size={16} color={colors.textSecondary} />
        </Pressable>
      ) : null}
      <View style={styles.topRow}>
        {/* v6.8.2 — the shared IconChip: follows «شكل خلفيات الأيقونات» and
            caps its glyph at ~60% of the 42dp side under the large scale. */}
        <IconChip
          name={ICONS[variant]}
          size={22}
          side={42}
          tint={variant === 'hidden' ? colors.accent : tint}
          iconColor={variant === 'hidden' ? colors.onAccent : tint}
        />
      </View>
      <Text style={[styles.title, variant === 'hidden' && { color: colors.onInk }]} numberOfLines={1}>
        {title}
      </Text>
      {variant === 'hidden' ? (
        <Text style={[styles.subtitle, { color: colors.onInk }]} numberOfLines={1}>
          {strings.hiddenEncryptedCaption}
        </Text>
      ) : null}
      {showCount ? (
        <Text style={styles.subtitle} numberOfLines={1}>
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
  cardHidden: {
    backgroundColor: colors.text,
  },
  cardPressed: {
    backgroundColor: colors.elevated,
    transform: [{ scale: 0.985 }],
  },
  /** 8.2.0 — top-LEFT corner of the card, above the cover. */
  menuButton: {
    // 8.2.0 — it was a 28% black circle at the card's top-LEFT, i.e. on top of
    // the cover thumbnails: it rendered, but on a dark theme over a busy photo
    // it was invisible and he reported it as missing. It is now an opaque
    // surface chip at the card's END corner with a border and its own
    // elevation, so nothing in the cover can hide it.
    position: 'absolute',
    top: spacing.xs,
    end: spacing.xs,
    zIndex: 3,
    elevation: 3,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
  },
  title: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
    includeFontPadding: false,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    includeFontPadding: false,
  },
});
