import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSettingsStore } from '@/state/settingsStore';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { SegmentedControl, type SegmentOption } from '@/features/settings/SegmentedControl';
import { ColorSwatches } from '@/features/settings/ColorSwatches';
import { FontSwatches } from '@/features/settings/FontSwatches';
import { switchAppFont } from '@/services/appFonts';
import { type IconStyleId } from '@/domain/iconStyle';
import { type FontFamilyId } from '@/domain/fontFamily';
import { Icon } from '@/ui/Icon';
import { useUiStore } from '@/state/uiStore';
import { strings } from '@/ui/strings.ar';
import { tints } from '@/ui/theme';

/**
 * v3.0 — settings sub-page body: المظهر والتخصيص (accent color, labels,
 * folder chip, filename, progress thickness).
 *
 * v6.4 — CUSTOMIZATION PACK (user request): شكل الأيقونات (one shape for the
 * whole app — default keeps the designed mix, outline/filled/sharp impose a
 * single variant) and خط التطبيق (Cairo / Tajawal / Almarai / Readex Pro,
 * previewed in each family's own typeface and applied LIVE by re-registering
 * the canonical family names).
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

/** The sample glyphs each icon-shape option preview row shows. */
const ICON_PREVIEW_NAMES = ['play-circle', 'heart', 'search', 'lock-closed'] as const;

export function AppearanceGroup(): React.JSX.Element {
  const accentColor = useSettingsStore((s) => s.accentColor);
  const showActionLabels = useSettingsStore((s) => s.showActionLabels);
  const showFolderChip = useSettingsStore((s) => s.showFolderChip);
  const showFilename = useSettingsStore((s) => s.showFilename);
  const progressThickness = useSettingsStore((s) => s.progressThickness);
  const iconStyle = useSettingsStore((s) => s.iconStyle);
  const fontFamily = useSettingsStore((s) => s.fontFamily);

  const setAccentColor = useSettingsStore((s) => s.setAccentColor);
  const setShowActionLabels = useSettingsStore((s) => s.setShowActionLabels);
  const setShowFolderChip = useSettingsStore((s) => s.setShowFolderChip);
  const setShowFilename = useSettingsStore((s) => s.setShowFilename);
  const setProgressThickness = useSettingsStore((s) => s.setProgressThickness);
  const setIconStyle = useSettingsStore((s) => s.setIconStyle);
  const setFontFamily = useSettingsStore((s) => s.setFontFamily);
  const showToast = useUiStore((s) => s.showToast);

  // v6.4 — the LIVE font swap: persist first, then re-register the canonical
  // names. A refused swap (exotic runtime) falls back to a restart hint
  // instead of silently doing nothing.
  const [fontBusy, setFontBusy] = useState(false);
  const pickFont = useCallback(
    (id: FontFamilyId) => {
      if (fontBusy || id === fontFamily) {
        return;
      }
      setFontBusy(true);
      void (async () => {
        await setFontFamily(id);
        const applied = await switchAppFont(id);
        setFontBusy(false);
        showToast(applied ? strings.fontAppliedToast : strings.fontRestartToast);
      })();
    },
    [fontBusy, fontFamily, setFontFamily, showToast],
  );

  return (
    <SettingsSection title={strings.settingsAppearance}>
      <SettingRow icon="color-palette"
        tint={tints.pink} label={strings.accentColor} variant="info" last />
      <ColorSwatches selected={accentColor} onSelect={(hex) => void setAccentColor(hex)} />

      {/* ── v6.4 — شكل الأيقونات ─────────────────────────────────────────── */}
      <SettingRow
        icon="shapes"
        tint={tints.violet}
        label={strings.iconStyleSetting}
        hint={strings.iconStyleSettingHint}
        variant="info"
        last
      />
      {/* Live preview: the sample glyphs render in the CURRENTLY selected
          shape, so the row itself changes as the user tries options. */}
      <View style={styles.iconPreviewRow} pointerEvents="none">
        {ICON_PREVIEW_NAMES.map((name) => (
          <Icon key={name} name={name} size={24} />
        ))}
        <Text style={styles.iconPreviewLabel}>{strings.iconPreviewRow}</Text>
      </View>
      <SegmentedControl
        options={ICON_STYLE_OPTIONS}
        selected={iconStyle}
        onSelect={(style) => void setIconStyle(style as IconStyleId)}
      />

      {/* ── v6.4 — خط التطبيق ───────────────────────────────────────────── */}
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
      <SettingRow icon="reorder-four"
        tint={tints.amber} label={strings.progressThickness} variant="info" last />
      <SegmentedControl
        options={THICKNESS_OPTIONS}
        selected={progressThickness}
        onSelect={(t) => void setProgressThickness(t as 2 | 3 | 4)}
      />
    </SettingsSection>
  );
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
  fontBusyRow: {
    paddingVertical: 6,
    alignItems: 'center',
  },
});
