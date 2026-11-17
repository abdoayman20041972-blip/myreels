import { useSettingsStore } from '@/state/settingsStore';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { SegmentedControl, type SegmentOption } from '@/features/settings/SegmentedControl';
import { ColorSwatches } from '@/features/settings/ColorSwatches';
import { strings } from '@/ui/strings.ar';
import { tints } from '@/ui/theme';

/**
 * v3.0 — settings sub-page body: المظهر والتخصيص (accent color, labels,
 * folder chip, filename, progress thickness).
 */
const THICKNESS_OPTIONS: readonly SegmentOption<number>[] = [
  { value: 2, label: strings.thin },
  { value: 3, label: strings.normal },
  { value: 4, label: strings.thick },
];

export function AppearanceGroup(): React.JSX.Element {
  const accentColor = useSettingsStore((s) => s.accentColor);
  const showActionLabels = useSettingsStore((s) => s.showActionLabels);
  const showFolderChip = useSettingsStore((s) => s.showFolderChip);
  const showFilename = useSettingsStore((s) => s.showFilename);
  const progressThickness = useSettingsStore((s) => s.progressThickness);

  const setAccentColor = useSettingsStore((s) => s.setAccentColor);
  const setShowActionLabels = useSettingsStore((s) => s.setShowActionLabels);
  const setShowFolderChip = useSettingsStore((s) => s.setShowFolderChip);
  const setShowFilename = useSettingsStore((s) => s.setShowFilename);
  const setProgressThickness = useSettingsStore((s) => s.setProgressThickness);

  return (
    <SettingsSection title={strings.settingsAppearance}>
      <SettingRow icon="color-palette"
        tint={tints.pink} label={strings.accentColor} variant="info" last />
      <ColorSwatches selected={accentColor} onSelect={(hex) => void setAccentColor(hex)} />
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
