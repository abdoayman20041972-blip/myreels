import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/ui/Icon';
import { previewFontName } from '@/services/appFonts';
import { FONT_FAMILY_IDS, type FontFamilyId } from '@/domain/fontFamily';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fontSizes, radius, spacing } from '@/ui/theme';

/**
 * v6.4 — font family picker: one chip per family, each rendered in ITS OWN
 * typeface (every family is registered under its real names at boot — see
 * services/appFonts), so the choice is a live preview, not a blind label.
 * Selecting a chip swaps the app-wide font immediately (the canonical family
 * names are re-registered with the winner's files).
 *
 * v6.8.2 — the chip is the NAME ALONE, at lg, in the family's own typeface
 * (the «أبجد هوز» sample line is gone — the name IS the sample), and the
 * selected chip's ✓ moved to a CORNER BADGE so it can never crowd the name.
 */

const LABELS: Record<FontFamilyId, string> = {
  cairo: strings.fontCairo,
  tajawal: strings.fontTajawal,
  almarai: strings.fontAlmarai,
  readex: strings.fontReadex,
};

export function FontSwatches({
  selected,
  onSelect,
}: {
  selected: FontFamilyId;
  onSelect: (id: FontFamilyId) => void;
}): React.JSX.Element {
  const accent = useAccent();
  return (
    <View style={styles.row}>
      {FONT_FAMILY_IDS.map((id) => {
        const isSelected = id === selected;
        return (
          <Pressable
            key={id}
            onPress={() => onSelect(id)}
            style={[
              styles.chip,
              isSelected && { borderColor: accent, backgroundColor: accent },
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            accessibilityLabel={LABELS[id]}
          >
            {/* The family's own name, set in its own typeface — the live
                preview. One line, lg, centered in the chip. */}
            <Text
              style={[
                styles.label,
                { fontFamily: previewFontName(id) },
                isSelected ? styles.labelSelected : { color: colors.text },
              ]}
              numberOfLines={1}
            >
              {LABELS[id]}
            </Text>
            {isSelected ? (
              /* v6.8.2 — the check rides the chip's top-start corner in its
                 own translucent badge: it can never overlap the name. */
              <View style={styles.checkBadge} pointerEvents="none">
                <Icon name="checkmark" size={13} color={colors.onAccent} />
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    paddingBottom: spacing.md,
  },
  chip: {
    flexGrow: 1,
    flexBasis: '42%',
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    backgroundColor: colors.raised,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 64,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  /** v6.8.2 — the name alone, big enough to judge the typeface. */
  label: {
    fontSize: fontSizes.lg,
    color: colors.text,
    includeFontPadding: false,
  },
  labelSelected: {
    color: colors.onAccent,
  },
  /** v6.8.2 — corner badge for the selected chip's checkmark. */
  checkBadge: {
    position: 'absolute',
    top: 6,
    start: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.washPressed,
  },
});
