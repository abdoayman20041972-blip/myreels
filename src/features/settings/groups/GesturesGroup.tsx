import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { useSettingsStore } from '@/state/settingsStore';
import { strings } from '@/ui/strings.ar';
import { tints } from '@/ui/theme';

/**
 * v3.0 — settings sub-page body: الإيماءات (read-only gesture cheatsheet).
 * v3.2 — the edge-gesture control (brightness / volume) is a live toggle.
 * v6.8.1 — the per-gesture hints retired settings-wide: the label names the
 * gesture, the icon carries its tint.
 */
export function GesturesGroup(): React.JSX.Element {
  const edgeGesturesEnabled = useSettingsStore((s) => s.edgeGesturesEnabled);
  return (
    <SettingsSection title={strings.gesturesSection}>
      <SettingRow
        icon="sunny"
        tint={tints.amber}
        label={strings.edgeGesturesSetting}
        variant="switch"
        value={edgeGesturesEnabled}
        onValueChange={(on) => void useSettingsStore.getState().setEdgeGesturesEnabled(on)}
      />
      <SettingRow
        icon="heart-outline"
        tint={tints.pink}
        label={strings.gestureDoubleTapTitle}
      />
      <SettingRow
        icon="play-forward"
        tint={tints.cyan} label={strings.gestureHoldTitle} />
      <SettingRow
        icon="swap-horizontal"
        tint={tints.violet} label={strings.gestureSeekTitle} />
      <SettingRow
        icon="expand"
        tint={tints.blue} label={strings.gesturePinchTitle} last />
    </SettingsSection>
  );
}
