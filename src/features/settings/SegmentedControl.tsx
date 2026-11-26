import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAccent, withAlpha, accentInk } from '@/ui/useAccent';
import { colors, fonts, spacing } from '@/ui/theme';

/**
 * v2.1 — segmented control: ALL options in ONE row with equal flex, so five
 * speed options never wrap to a second line. v6.2 — the selected segment is
 * a FILLED pill (accent fill, white text) instead of a tinted outline: far
 * clearer at a glance on the new raised cards.
 *
 * v6.8 — SELECTION CLARITY + GRID MODE:
 * - the active segment now reads as a HIGHLIGHTED STATE, not a filled blob:
 *   an accent BORDER + a soft accent-tinted fill + accent-colored bold text
 *   (the user's «حدود بلون التمييز + خلفية نشطة»), which survives every
 *   accent color instead of washing the label out on light presets;
 * - `columns={2}` wraps the options into a 2×2 grid (the lock-timeout row:
 *   four options in ONE line left each a cramped touch target).
 */
export type SegmentOption<T extends string | number> = {
  value: T;
  label: string;
};

export function SegmentedControl<T extends string | number>({
  options,
  selected,
  onSelect,
  columns,
}: {
  options: readonly SegmentOption<T>[];
  selected: T;
  onSelect: (value: T) => void;
  /** v6.8 — wrap the options into a grid of N columns (e.g. the 2×2
   *  lock-timeout layout) instead of the single equal-flex row. */
  columns?: 2;
}): React.JSX.Element {
  const accent = useAccent();
  const gridded = columns === 2;
  return (
    <View style={[styles.row, gridded && styles.rowGrid]}>
      {options.map((option) => {
        const isSelected = option.value === selected;
        return (
          <Pressable
            key={String(option.value)}
            style={[
              styles.segment,
              gridded && styles.segmentGrid,
              isSelected && {
                borderColor: accent,
                borderWidth: 1.5,
                backgroundColor: withAlpha(accent, 0.16),
              },
            ]}
            onPress={() => onSelect(option.value)}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: isSelected }}
          >
            <Text
              style={[
                styles.text,
                isSelected && { color: accentInk(accent), fontFamily: fonts.bold },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    paddingBottom: spacing.md,
  },
  /** v6.8 — the 2-column grid variant: two options per row at ~half width. */
  rowGrid: {
    flexWrap: 'wrap',
    rowGap: spacing.sm,
  },
  segment: {
    flex: 1, // equal width — the whole point of this control
    minHeight: 40,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    backgroundColor: colors.raised,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  /** Grid cells drop the flex grow for a fixed ~48% basis (+ gap = 100%). */
  segmentGrid: {
    flex: 0,
    flexBasis: '48.5%',
    minHeight: 44,
  },
  text: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    textAlign: 'center',
  },
});
