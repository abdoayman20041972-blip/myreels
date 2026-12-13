import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';
import { hapticSelect } from '@/ui/haptics';
import { FOLDER_SORT_OPTIONS, type FolderSortMode } from '@/domain/advancedSort';

export const SORT_LABELS: Record<FolderSortMode, string> = {
  newest: strings.sortNewest,
  oldest: strings.sortOldest,
  name: strings.sortName,
  duration: strings.sortDuration,
  shortest: strings.sortShortest,
  largest: strings.sortLargest,
  smallest: strings.sortSmallest,
  mostPlayed: strings.sortMostPlayed,
  random: strings.sortRandom,
  manual: strings.sortManual,
};

export function SortSheet({
  visible,
  current,
  onSelect,
  onClose,
}: {
  visible: boolean;
  current: FolderSortMode;
  onSelect: (mode: FolderSortMode) => void;
  onClose: () => void;
}): React.JSX.Element {
  const accent = useAccent();
  return (
    <Sheet visible={visible} onClose={onClose}>
      <SheetHandle />
      <Text style={styles.title}>{strings.sortSheetTitle}</Text>
      <View style={styles.list}>
        {FOLDER_SORT_OPTIONS.map((mode) => {
          const selected = mode === current;
          return (
            <Pressable
              key={mode}
              style={[styles.option, selected && styles.optionSelected, selected && { borderColor: accent }]}
              onPress={() => {
                hapticSelect();
                onSelect(mode);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={SORT_LABELS[mode]}
            >
              <Text style={[styles.optionText, selected && styles.optionTextSelected]}>{SORT_LABELS[mode]}</Text>
              {selected ? <Icon name="checkmark" size={20} color={colors.text} /> : null}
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
  list: { paddingHorizontal: spacing.lg, gap: spacing.xs, paddingBottom: spacing.lg },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: hitTarget,
    borderRadius: radius.card,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.elevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  optionSelected: { backgroundColor: colors.surface },
  optionText: { color: colors.text, fontFamily: fonts.semiBold, fontSize: fontSizes.md },
  optionTextSelected: { fontFamily: fonts.bold },
});
