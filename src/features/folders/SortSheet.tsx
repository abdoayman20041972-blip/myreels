import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';
import { hapticSelect } from '@/ui/haptics';
import { FOLDER_SORT_OPTIONS, type FolderSortMode } from '@/domain/advancedSort';
import { LIBRARY_FILTERS, type LibraryFilter } from '@/domain/libraryFilter';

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
};

/** The three filters, by their label. */
export const FILTER_LABELS: Record<LibraryFilter, string> = {
  all: strings.filterAll,
  unseen: strings.filterUnseen,
  liked: strings.filterLiked,
};

/**
 * Phase 5 — the sort sheet, opened from the ONE chip above the folder grid.
 *
 * 8.2.0 — FILTERS MOVED IN HERE. The row of filter chips that used to sit
 * above the grid (الكل / غير مشاهد / المعجب بها) is gone; the three choices
 * now live at the top of this sheet, above the sort modes, so filter and sort
 * are picked from one place. The filtering itself is unchanged — the screen
 * still applies it to the grid and to the feed queue it stages.
 *
 * A filter tap applies at once and LEAVES THE SHEET OPEN (he usually wants to
 * set the order right after it); a sort tap applies and closes, which is the
 * behaviour this sheet always had.
 */
export function SortSheet({
  visible,
  current,
  filter,
  onSelect,
  onFilter,
  onClose,
}: {
  visible: boolean;
  current: FolderSortMode;
  filter: LibraryFilter;
  onSelect: (mode: FolderSortMode) => void;
  onFilter: (filter: LibraryFilter) => void;
  onClose: () => void;
}): React.JSX.Element {
  const accent = useAccent();
  return (
    // scroll: nine sort modes plus the filter row can pass the sheet's 82% cap
    // at a large font scale; it scrolls instead of clipping the last mode.
    <Sheet visible={visible} onClose={onClose} scroll>
      <SheetHandle />
      <Text style={styles.title}>{strings.sortSheetTitle}</Text>

      <Text style={styles.sectionLabel}>{strings.sortSheetFilterSection}</Text>
      <View style={styles.filterRow}>
        {LIBRARY_FILTERS.map((key) => {
          const selected = key === filter;
          return (
            <Pressable
              key={key}
              testID={`filter-${key}`}
              style={[
                styles.filterChip,
                selected && { backgroundColor: accent, borderColor: accent },
              ]}
              onPress={() => {
                hapticSelect();
                onFilter(key);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={FILTER_LABELS[key]}
            >
              <Text style={[styles.filterText, selected && styles.filterTextSelected]}>
                {FILTER_LABELS[key]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.sectionLabel}>{strings.sortSheetSortSection}</Text>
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
  sectionLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.xs,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  filterChip: {
    backgroundColor: colors.elevated,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    minHeight: 40,
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  filterText: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: fontSizes.sm },
  // Text on the accent fill: the ink token, exactly like the chips this
  // replaces used.
  filterTextSelected: { color: colors.onAccent, fontFamily: fonts.bold },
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
