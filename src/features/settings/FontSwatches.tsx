import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/ui/Icon';
import { previewFontName } from '@/services/appFonts';
import { FONT_FAMILY_IDS, type FontFamilyId } from '@/domain/fontFamily';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';

/**
 * v6.4 — font family picker: one chip per family, each rendered in ITS OWN
 * typeface (every family is registered under its real names at boot — see
 * services/appFonts), so the choice is a live preview, not a blind label.
 * Selecting a chip swaps the app-wide font immediately (the canonical family
 * names are re-registered with the winner's files).
 *
 * v6.8 — the selected chip's ✓ rides 6dp above the chip's bottom edge
 * (centered, absolutely positioned) instead of trailing the label in the
 * flow, where it sat glued to the border.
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
            {/* The preview text renders in the family's own typeface. */}
            <Text
              style={[
                styles.sample,
                { fontFamily: previewFontName(id) },
                isSelected ? styles.sampleSelected : { color: colors.text },
              ]}
              numberOfLines={1}
            >
              أبجد هوز
            </Text>
            <Text
              style={[
                styles.label,
                isSelected ? styles.labelSelected : null,
                { fontFamily: previewFontName(id) },
              ]}
              numberOfLines={1}
            >
              {LABELS[id]}
            </Text>
            {isSelected ? (
              /* v6.8 — the check floats clear of the bottom edge (raised
                 6dp above its old resting spot) instead of trailing the
                 label inside the flow. */
              <View style={styles.checkWrap} pointerEvents="none">
                <Icon name="checkmark" size={14} color="#FFFFFF" />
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
    gap: 2,
    minHeight: 64,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  sample: {
    fontSize: fontSizes.xl,
    color: colors.text,
  },
  sampleSelected: {
    color: '#FFFFFF',
  },
  label: {
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    color: colors.textSecondary,
  },
  labelSelected: {
    color: '#FFFFFF',
    fontFamily: fonts.semiBold,
  },
  /** v6.8 — the selected chip's checkmark: lifted 6dp off the bottom edge. */
  checkWrap: {
    position: 'absolute',
    bottom: 14,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
});
