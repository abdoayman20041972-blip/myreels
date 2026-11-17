import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, spacing } from '@/ui/theme';

/**
 * v2.1 — segmented control: ALL options in ONE row with equal flex, so five
 * speed options never wrap to a second line. v6.2 — the selected segment is
 * a FILLED pill (accent fill, white text) instead of a tinted outline: far
 * clearer at a glance on the new raised cards.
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
              isSelected && { backgroundColor: accent, borderColor: accent },
            ]}
            onPress={() => onSelect(option.value)}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: isSelected }}
          >
            <Text
              style={[
                styles.text,
                isSelected && styles.textSelected,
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
  text: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: 13,
  },
  textSelected: {
    color: '#FFFFFF',
    fontFamily: fonts.bold,
  },
});
