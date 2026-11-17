import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSettingsStore } from '@/state/settingsStore';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { SegmentedControl, type SegmentOption } from '@/features/settings/SegmentedControl';
import { ColorSwatches } from '@/features/settings/ColorSwatches';
import { FontSwatches } from '@/features/settings/FontSwatches';
import { switchAppFont } from '@/services/appFonts';
import {
  type IconChipStyleId,
  type IconSizeScaleId,
  type IconStyleId,
} from '@/domain/iconStyle';
import { type FontFamilyId } from '@/domain/fontFamily';
import { Icon } from '@/ui/Icon';
import { IconChip } from '@/ui/IconChip';
import { useUiStore } from '@/state/uiStore';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, spacing, tints } from '@/ui/theme';

/**
 * v3.0 — settings sub-page body: المظهر والتخصيص.
 *
 * v6.4 — CUSTOMIZATION PACK (user request): شكل الأيقونات (one shape for the
 * whole app — default keeps the designed mix, outline/filled/sharp impose a
 * single variant) and خط التطبيق (Cairo / Tajawal / Almarai / Readex Pro,
 * previewed in each family's own typeface).
 *
 * v6.5 — RESTRUCTURED (the «إعادة هيكلة للإعدادات» request): the group now
 * reads as four labelled sub-sections — الألوان / الأيقونات / الخطوط /
 * عناصر الواجهة — instead of one undifferentiated pile, and the icon area
 * grew two NEW dimensions: حجم الأيقونات (small/normal/large scale on every
 * glyph) and شكل خلفيات الأيقونات (the tinted chips behind list icons).
 *
 * v6.5 — the FONT flow swaps NATIVELY FIRST (services/appFonts now calls the
 * ExpoFontLoader native module directly — the JS loadAsync is a no-op for a
 * loaded name and Android has no unloadAsync, which is why the v6.4 switch
 * silently did nothing), persists second, and only then bumps the remount
 * tick so the root re-mounts and every Text re-resolves in the new typeface.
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

export function AppearanceGroup(): React.JSX.Element {
  const accentColor = useSettingsStore((s) => s.accentColor);
  const showActionLabels = useSettingsStore((s) => s.showActionLabels);
  const showFolderChip = useSettingsStore((s) => s.showFolderChip);
  const showFilename = useSettingsStore((s) => s.showFilename);
  const progressThickness = useSettingsStore((s) => s.progressThickness);
  const iconStyle = useSettingsStore((s) => s.iconStyle);
  const iconSizeScale = useSettingsStore((s) => s.iconSizeScale);
  const iconChipStyle = useSettingsStore((s) => s.iconChipStyle);
  const fontFamily = useSettingsStore((s) => s.fontFamily);

  const setAccentColor = useSettingsStore((s) => s.setAccentColor);
  const setShowActionLabels = useSettingsStore((s) => s.setShowActionLabels);
  const setShowFolderChip = useSettingsStore((s) => s.setShowFolderChip);
  const setShowFilename = useSettingsStore((s) => s.setShowFilename);
  const setProgressThickness = useSettingsStore((s) => s.setProgressThickness);
  const setIconStyle = useSettingsStore((s) => s.setIconStyle);
  const setIconSizeScale = useSettingsStore((s) => s.setIconSizeScale);
  const setIconChipStyle = useSettingsStore((s) => s.setIconChipStyle);
  const setFontFamily = useSettingsStore((s) => s.setFontFamily);
  const bumpFontRemount = useSettingsStore((s) => s.bumpFontRemount);
  const showToast = useUiStore((s) => s.showToast);

  // v6.5 — the LIVE font swap, fixed: swap the NATIVE registration first,
  // persist the choice second, and remount the tree ONLY on success (the
  // remount is what makes already-mounted screens paint the new typeface).
  const [fontBusy, setFontBusy] = useState(false);
  const pickFont = useCallback(
    (id: FontFamilyId) => {
      if (fontBusy || id === fontFamily) {
        return;
      }
      setFontBusy(true);
      void (async () => {
        const applied = await switchAppFont(id);
        await setFontFamily(id);
        setFontBusy(false);
        if (applied) {
          bumpFontRemount();
          showToast(strings.fontAppliedToast);
        } else {
          showToast(strings.fontRestartToast);
        }
      })();
    },
    [fontBusy, fontFamily, setFontFamily, bumpFontRemount, showToast],
  );

  return (
    <SettingsSection title={strings.settingsAppearance}>
      {/* ── الألوان ─────────────────────────────────────────────────────── */}
      <SubHeader label={strings.appearanceColorsSection} />
      <SettingRow icon="color-palette"
        tint={tints.pink} label={strings.accentColor} variant="info" matchHintHeight last />
      <ColorSwatches selected={accentColor} onSelect={(hex) => void setAccentColor(hex)} />

      {/* ── الأيقونات ───────────────────────────────────────────────────── */}
      <SubHeader label={strings.appearanceIconsSection} />
      <SettingRow
        icon="shapes"
        tint={tints.violet}
        label={strings.iconStyleSetting}
        hint={strings.iconStyleSettingHint}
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
        hint={strings.iconSizeScaleSettingHint}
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
        hint={strings.iconChipStyleSettingHint}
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

      {/* ── الخطوط ──────────────────────────────────────────────────────── */}
      <SubHeader label={strings.appearanceFontsSection} />
      <SettingRow
        icon="text"
        tint={tints.cyan}
        label={strings.fontSetting}
        hint={strings.fontSettingHint}
        variant="info"
        last
      />
      {fontBusy ? (
        <View style={styles.fontBusyRow}>
          <ActivityIndicator size="small" />
        </View>
      ) : null}
      <FontSwatches selected={fontFamily} onSelect={pickFont} />

      {/* ── عناصر الواجهة ───────────────────────────────────────────────── */}
      <SubHeader label={strings.appearanceFeedSection} />
      <SettingRow
        icon="text"
        tint={tints.violet}
        label={strings.showActionLabels}
        hint={strings.showActionLabelsHint}
        variant="switch"
        value={showActionLabels}
        onValueChange={(next) => void setShowActionLabels(next)}
      />
      <SettingRow
        icon="folder-outline"
        tint={tints.blue}
        label={strings.showFolderChip}
        hint={strings.showFolderChipHint}
        variant="switch"
        value={showFolderChip}
        onValueChange={(next) => void setShowFolderChip(next)}
      />
      <SettingRow
        icon="document-text-outline"
        tint={tints.cyan}
        label={strings.showFilename}
        hint={strings.showFilenameHint}
        variant="switch"
        value={showFilename}
        onValueChange={(next) => void setShowFilename(next)}
      />
      {/* v6.7 — matchHintHeight: no hint of its own, but padded to the
          exact height/label offset of the hinted switch rows above, so the
          «عناصر الواجهة» section reads as one even rhythm. */}
      <SettingRow icon="reorder-four"
        tint={tints.amber} label={strings.progressThickness} variant="info" matchHintHeight last />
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
  fontBusyRow: {
    paddingVertical: 6,
    alignItems: 'center',
  },
});
