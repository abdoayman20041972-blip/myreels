import { useCallback, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSettingsStore } from '@/state/settingsStore';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { SegmentedControl, type SegmentOption } from '@/features/settings/SegmentedControl';
import { ColorSwatches } from '@/features/settings/ColorSwatches';
import { type IconChipStyleId, type IconSizeScaleId, type IconStyleId } from '@/domain/iconStyle';
import { Icon } from '@/ui/Icon';
import { IconChip } from '@/ui/IconChip';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, saveThemeMode, spacing, themeMode, tints } from '@/ui/theme';
import type { ThemeMode } from '@/domain/themeMode';

/**
 * v3.0 — settings sub-page body: المظهر والتخصيص.
 *
 * v6.4 — CUSTOMIZATION PACK: شكل الأيقونات (one shape for the whole app).
 *
 * v6.5 — RESTRUCTURED (the «إعادة هيكلة للإعدادات» request): the group now
 * reads as three labelled sub-sections — الألوان / الأيقونات /
 * عناصر الواجهة — instead of one undifferentiated pile, and the icon area
 * grew two NEW dimensions: حجم الأيقونات (small/normal/large scale on every
 * glyph) and شكل خلفيات الأيقونات (the tinted chips behind list icons).
 */
const THICKNESS_OPTIONS: readonly SegmentOption<number>[] = [
  { value: 2, label: strings.thin },
  { value: 3, label: strings.normal },
  { value: 4, label: strings.thick },
];

const ICON_STYLE_OPTIONS: readonly SegmentOption<IconStyleId>[] = [
  { value: 'default', label: strings.iconStyleDefault },
  { value: 'outline', label: strings.iconStyleOutline },
  { value: 'filled', label: strings.iconStyleFilled },
  { value: 'sharp', label: strings.iconStyleSharp },
];

const ICON_SIZE_OPTIONS: readonly SegmentOption<IconSizeScaleId>[] = [
  { value: 'small', label: strings.iconSizeSmall },
  { value: 'normal', label: strings.normal },
  { value: 'large', label: strings.iconSizeLarge },
];

const ICON_CHIP_OPTIONS: readonly SegmentOption<IconChipStyleId>[] = [
  { value: 'rounded', label: strings.iconChipRounded },
  { value: 'square', label: strings.iconChipSquare },
  { value: 'circle', label: strings.iconChipCircle },
];

/** The sample glyphs each icon-shape option preview row shows. */
const ICON_PREVIEW_NAMES = ['play-circle', 'heart', 'search', 'lock-closed'] as const;

const THEME_OPTIONS: readonly SegmentOption<ThemeMode>[] = [
  { value: 'light', label: strings.themeLight },
  { value: 'dark', label: strings.themeDark },
  { value: 'system', label: strings.themeSystem },
];

export function AppearanceGroup(): React.JSX.Element {
  const [theme, setTheme] = useState<ThemeMode>(themeMode);
  const accentColor = useSettingsStore((s) => s.accentColor);
  const showFolderChip = useSettingsStore((s) => s.showFolderChip);
  const showFilename = useSettingsStore((s) => s.showFilename);
  const progressThickness = useSettingsStore((s) => s.progressThickness);
  const iconStyle = useSettingsStore((s) => s.iconStyle);
  const iconSizeScale = useSettingsStore((s) => s.iconSizeScale);
  const iconChipStyle = useSettingsStore((s) => s.iconChipStyle);

  const setAccentColor = useSettingsStore((s) => s.setAccentColor);
  const setShowFolderChip = useSettingsStore((s) => s.setShowFolderChip);
  const setShowFilename = useSettingsStore((s) => s.setShowFilename);
  const setProgressThickness = useSettingsStore((s) => s.setProgressThickness);
  const setIconStyle = useSettingsStore((s) => s.setIconStyle);
  const setIconSizeScale = useSettingsStore((s) => s.setIconSizeScale);
  const setIconChipStyle = useSettingsStore((s) => s.setIconChipStyle);

  return (
    <SettingsSection title={strings.settingsAppearance}>
      {/* ── السمة: فاتح / داكن / حسب النظام ───────────────────────────── */}
      <SubHeader label={strings.themeSection} />
      <SegmentedControl
        options={THEME_OPTIONS}
        selected={theme}
        onSelect={(mode) => {
          setTheme(mode as ThemeMode);
          saveThemeMode(mode as ThemeMode);
        }}
      />
      {theme !== themeMode ? (
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          <Text
            style={{
              color: colors.textSecondary,
              fontFamily: fonts.regular,
              fontSize: fontSizes.sm,
            }}
          >
            {strings.themeRestartNote}
          </Text>
          <Pressable
            onPress={() => BackHandler.exitApp()}
            accessibilityRole="button"
            style={{ alignSelf: 'flex-start', paddingVertical: spacing.sm }}
          >
            <Text style={{ color: colors.text, fontFamily: fonts.bold, fontSize: fontSizes.md }}>
              {strings.themeCloseNow}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* ── الألوان ─────────────────────────────────────────────────────── */}
      <SubHeader label={strings.appearanceColorsSection} />
      <SettingRow
        icon="color-palette"
        tint={tints.pink}
        label={strings.accentColor}
        variant="info"
        matchHintHeight
        last
      />
      <ColorSwatches selected={accentColor} onSelect={(hex) => void setAccentColor(hex)} />

      {/* ── الأيقونات ───────────────────────────────────────────────────── */}
      <SubHeader label={strings.appearanceIconsSection} />
      <SettingRow
        icon="shapes"
        tint={tints.violet}
        label={strings.iconStyleSetting}
        variant="info"
      />
      {/* Live preview: the sample glyphs render in the CURRENTLY selected
          shape, so the row itself changes as the user tries options.
          v6.8 — the «معاينة» label pairs with a live EYE glyph, marking the
          strip as an interactive mirror of the current choice. */}
      <View style={styles.iconPreviewRow} pointerEvents="none">
        {ICON_PREVIEW_NAMES.map((name) => (
          <Icon key={name} name={name} size={24} />
        ))}
        <View style={styles.iconPreviewLabelRow}>
          <Icon name="eye-outline" size={13} color={colors.textSecondary} />
          <Text style={styles.iconPreviewLabel}>{strings.iconPreviewRow}</Text>
        </View>
      </View>
      <SegmentedControl
        options={ICON_STYLE_OPTIONS}
        selected={iconStyle}
        onSelect={(style) => void setIconStyle(style as IconStyleId)}
      />

      {/* v6.5 — حجم الأيقونات: every glyph in the app scales together. */}
      <SettingRow
        icon="resize"
        tint={tints.cyan}
        label={strings.iconSizeScaleSetting}
        variant="info"
      />
      <SegmentedControl
        options={ICON_SIZE_OPTIONS}
        selected={iconSizeScale}
        onSelect={(scale) => void setIconSizeScale(scale as IconSizeScaleId)}
      />

      {/* v6.5 — شكل خلفيات الأيقونات: the chip shape, previewed live. */}
      <SettingRow
        icon="square-outline"
        tint={tints.amber}
        label={strings.iconChipStyleSetting}
        variant="info"
      />
      <View style={styles.chipPreviewRow} pointerEvents="none">
        <IconChip name="play-circle" tint={tints.cyan} side={44} />
        <IconChip name="heart" tint={tints.pink} side={44} />
        <IconChip name="search" tint={tints.violet} side={44} />
        <IconChip name="lock-closed" tint={tints.green} side={44} />
      </View>
      <SegmentedControl
        options={ICON_CHIP_OPTIONS}
        selected={iconChipStyle}
        onSelect={(style) => void setIconChipStyle(style as IconChipStyleId)}
      />

      {/* ── عناصر الواجهة ───────────────────────────────────────────────── */}
      <SubHeader label={strings.appearanceFeedSection} />
      <SettingRow
        icon="folder-outline"
        tint={tints.blue}
        label={strings.showFolderChip}
        variant="switch"
        value={showFolderChip}
        onValueChange={(next) => void setShowFolderChip(next)}
      />
      <SettingRow
        icon="document-text-outline"
        tint={tints.cyan}
        label={strings.showFilename}
        variant="switch"
        value={showFilename}
        onValueChange={(next) => void setShowFilename(next)}
      />
      {/* v6.7 — matchHintHeight: keeps the same even rhythm across the
          section. v6.8.1 — every row is hint-free now, so the prop is a
          uniform no-op that guards future hinted siblings. */}
      <SettingRow
        icon="reorder-four"
        tint={tints.amber}
        label={strings.progressThickness}
        variant="info"
        matchHintHeight
        last
      />
      <SegmentedControl
        options={THICKNESS_OPTIONS}
        selected={progressThickness}
        onSelect={(t) => void setProgressThickness(t as 2 | 3 | 4)}
      />
    </SettingsSection>
  );
}

/** v6.5 — the labelled sub-section header inside a settings group. */
function SubHeader({ label }: { label: string }): React.JSX.Element {
  return <Text style={styles.subHeader}>{label}</Text>;
}

const styles = StyleSheet.create({
  /** The live icon-shape preview strip under the iconStyle row. */
  iconPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    paddingVertical: 10,
  },
  iconPreviewLabel: {
    fontSize: 12,
    opacity: 0.6,
  },
  /** v6.8 — the eye glyph + «معاينة» travel together as one unit. */
  iconPreviewLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  /** v6.5 — the live chip-shape preview strip. */
  chipPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingVertical: 10,
  },
  /** v6.5 — the sub-section header (colors / icons / fonts / feed elements). */
  subHeader: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xs,
    letterSpacing: 0.4,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xs,
  },
});
