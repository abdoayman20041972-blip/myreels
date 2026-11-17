import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSettingsStore } from '@/state/settingsStore';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { useUiStore } from '@/state/uiStore';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, radius, spacing, tints } from '@/ui/theme';

/**
 * v6.5 — settings sub-page body: البحث (part of the settings restructure).
 *
 * Owns the search experience the user asked for:
 * - «اقتراحات أثناء الكتابة» — the chips matching the typed letters,
 * - «صف الهاشتاقات وآخر عمليات البحث» — the idle row (most-repeated names
 *   + recent searches); BOTH hideable, as requested,
 * - «مسح سجل البحث» — wipes the persisted recent-search list.
 *
 * v6.8 — «مسح سجل البحث» became a real OUTLINED BUTTON (trash icon + light
 * frame) instead of a plain list row, so it reads as the action it is.
 */
export function SearchGroup(): React.JSX.Element {
  const searchSuggestionsEnabled = useSettingsStore((s) => s.searchSuggestionsEnabled);
  const searchHashtagsEnabled = useSettingsStore((s) => s.searchHashtagsEnabled);
  const searchHistory = useSettingsStore((s) => s.searchHistory);
  const setSearchSuggestionsEnabled = useSettingsStore((s) => s.setSearchSuggestionsEnabled);
  const setSearchHashtagsEnabled = useSettingsStore((s) => s.setSearchHashtagsEnabled);
  const clearSearchHistory = useSettingsStore((s) => s.clearSearchHistory);
  const showToast = useUiStore((s) => s.showToast);

  return (
    <SettingsSection title={strings.searchSection}>
      <SettingRow
        icon="search"
        tint={tints.cyan}
        label={strings.searchSuggestionsSetting}
        hint={strings.searchSuggestionsSettingHint}
        variant="switch"
        value={searchSuggestionsEnabled}
        onValueChange={(next) => void setSearchSuggestionsEnabled(next)}
      />
      <SettingRow
        icon="pricetags"
        tint={tints.violet}
        label={strings.searchHashtagsSetting}
        hint={strings.searchHashtagsSettingHint}
        variant="switch"
        value={searchHashtagsEnabled}
        onValueChange={(next) => void setSearchHashtagsEnabled(next)}
      />
      {/* v6.8 — the clear-history ACTION as an outlined button: a trash
          glyph + a light frame separate it from the toggle rows above (a
          plain row read as just another setting). */}
      <Pressable
        style={({ pressed }) => [styles.clearButton, pressed && styles.clearPressed]}
        onPress={() => {
          void clearSearchHistory().then(() => {
            showToast(strings.clearSearchHistoryDoneToast);
          });
        }}
        accessibilityRole="button"
        accessibilityLabel={strings.clearSearchHistorySetting}
      >
        <Icon name="trash-outline" size={18} color={tints.red} />
        <Text style={styles.clearText}>{strings.clearSearchHistorySetting}</Text>
      </Pressable>
      {/* The live history preview (what «مسح» will wipe). */}
      {searchHistory.length > 0 ? (
        <View style={styles.historyBox} pointerEvents="none">
          <Text style={styles.historyLabel}>{strings.recentSearchesLabel}</Text>
          <Text style={styles.historyList} numberOfLines={3}>
            {searchHistory.join(' · ')}
          </Text>
        </View>
      ) : null}
      {/* v6.5.2 — the info row used to repeat the page subtitle verbatim;
          it now carries a real answer: WHERE in the app these rows appear. */}
      <SettingRow
        icon="information-circle-outline"
        tint={tints.blue}
        label={strings.searchSettingsWhereTitle}
        hint={strings.searchSettingsWhereHint}
        last
      />
    </SettingsSection>
  );
}

const styles = StyleSheet.create({
  /** v6.8 — the outlined clear-history button. */
  clearButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    minHeight: 46,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  clearPressed: {
    backgroundColor: colors.elevated,
  },
  clearText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  historyBox: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.xs,
  },
  historyLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xs,
  },
  historyList: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    lineHeight: 20,
  },
});
