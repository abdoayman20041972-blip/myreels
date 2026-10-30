import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';
import { hapticSelect } from '@/ui/haptics';

/**
 * Speed sheet: 0.5 / 0.75 / 1 / 1.25 / 1.5 / 2 — saved PER VIDEO (plan 5.8).
 */
export const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

type SpeedSheetProps = {
  visible: boolean;
  currentRate: number;
  onSelect: (rate: number) => void;
  onClose: () => void;
};

export function SpeedSheet({
  visible,
  currentRate,
  onSelect,
  onClose,
}: SpeedSheetProps): React.JSX.Element {
  const accent = useAccent();
  return (
    <Sheet visible={visible} onClose={onClose}>
      <SheetHandle />
      <Text style={styles.title}>{strings.speed}</Text>
      <View style={styles.list}>
        {SPEED_OPTIONS.map((rate) => {
          const selected = Math.abs(currentRate - rate) < 0.001;
          return (
            <Pressable
              key={rate}
              style={[styles.option, selected && styles.optionSelected, selected && { borderColor: accent }]}
              onPress={() => {
                hapticSelect();
                onSelect(rate);
              }}
              accessibilityLabel={`${strings.speed} ${rate}x`}
            >
              <Text style={[styles.optionText, selected && styles.optionTextSelected, selected && { color: accent }]}>
                {rate}x
              </Text>
              {selected ? <Icon name="checkmark" size={20} color={accent} /> : null}
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  list: {
    paddingHorizontal: spacing.lg,
    gap: spacing.xs,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: hitTarget,
    borderRadius: radius.card,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.surface,
  },
  optionSelected: {
    backgroundColor: colors.elevated,
    borderWidth: StyleSheet.hairlineWidth,
  },
  optionText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  optionTextSelected: {
    fontFamily: fonts.bold,
  },
});
