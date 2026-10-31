import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { useSettingsStore } from '@/state/settingsStore';
import { strings } from '@/ui/strings.ar';

/**
 * v3.0 — settings sub-page body: الإيماءات (read-only gesture cheatsheet).
 * v3.2 — the edge-gesture control (brightness / volume) is a live toggle.
 */
export function GesturesGroup(): React.JSX.Element {
  const edgeGesturesEnabled = useSettingsStore((s) => s.edgeGesturesEnabled);
  return (
    <SettingsSection title={strings.gesturesSection}>
      <SettingRow
        icon="sunny"
        label={strings.edgeGesturesSetting}
        hint={strings.edgeGesturesHint}
        variant="switch"
        value={edgeGesturesEnabled}
        onValueChange={(on) => void useSettingsStore.getState().setEdgeGesturesEnabled(on)}
      />
      <SettingRow
        icon="heart-outline"
        label={strings.gestureDoubleTapTitle}
        hint={strings.gestureDoubleTapHint}
      />
      <SettingRow icon="play-forward" label={strings.gestureHoldTitle} hint={strings.gestureHoldHint} />
      <SettingRow icon="swap-horizontal" label={strings.gestureSeekTitle} hint={strings.gestureSeekHint} />
      <SettingRow icon="expand" label={strings.gesturePinchTitle} hint={strings.gesturePinchHint} last />
    </SettingsSection>
  );
}
