import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAccent, withAlpha } from '@/ui/useAccent';
import { colors, fonts, spacing } from '@/ui/theme';

/**
 * v2.1 — segmented control: ALL options in ONE row with equal flex, so five
 * speed options never wrap to a second line. Selected = accent fill (alpha
 * 0.18) + accent border.
 */
export type SegmentOption<T extends string | number> = {
  value: T;
  label: string;
};

export function SegmentedControl<T extends string | number>({
  options,
  selected,
  onSelect,
}: {
  options: readonly SegmentOption<T>[];
  selected: T;
  onSelect: (value: T) => void;
}): React.JSX.Element {
  const accent = useAccent();
  return (
    <View style={styles.row}>
      {options.map((option) => {
        const isSelected = option.value === selected;
        return (
          <Pressable
            key={String(option.value)}
            style={[
              styles.segment,
              isSelected && { backgroundColor: withAlpha(accent, 0.18), borderColor: accent },
            ]}
            onPress={() => onSelect(option.value)}
            accessibilityRole="button"
            accessibilityLabel={option.label}
          >
            <Text style={[styles.text, isSelected && { color: accent, fontFamily: fonts.bold }]}>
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
    paddingHorizontal: 14,
    paddingVertical: spacing.sm,
  },
  segment: {
    flex: 1, // equal width — the whole point of this control
    minHeight: 40,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.elevated,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  text: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
});
