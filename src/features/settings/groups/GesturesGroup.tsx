import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { strings } from '@/ui/strings.ar';

/**
 * v3.0 — settings sub-page body: الإيماءات (read-only gesture cheatsheet).
 */
export function GesturesGroup(): React.JSX.Element {
  return (
    <SettingsSection title={strings.gesturesSection}>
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
