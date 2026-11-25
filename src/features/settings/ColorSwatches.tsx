import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from '@/ui/Icon';
import { ACCENT_PRESETS, colors } from '@/ui/theme';

/**
 * v2.1 — accent color picker: a row of the 3 preset swatches. The selected
 * one gets an ink ring + a check glyph.
 */
export function ColorSwatches({
  selected,
  onSelect,
}: {
  selected: string;
  onSelect: (hex: string) => void;
}): React.JSX.Element {
  return (
    <View style={styles.row}>
      {ACCENT_PRESETS.map((hex) => {
        const isSelected = hex === selected;
        return (
          <Pressable
            key={hex}
            onPress={() => onSelect(hex)}
            style={[styles.swatch, isSelected && styles.swatchSelected, { backgroundColor: hex }]}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            accessibilityLabel={hex}
          >
            {isSelected ? <Icon name="checkmark" size={16} color={colors.onAccent} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatch: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchSelected: {
    borderWidth: 2.5,
    borderColor: colors.text,
  },
});
