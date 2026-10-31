import { useSettingsStore, DEFAULT_SPEED_OPTIONS } from '@/state/settingsStore';
import type { DefaultSpeed } from '@/domain/playbackRate';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { SegmentedControl, type SegmentOption } from '@/features/settings/SegmentedControl';
import { strings } from '@/ui/strings.ar';

/**
 * v3.0 — settings sub-page body: التشغيل (sound, haptics, hide-watched,
 * default speed). Extracted verbatim from the pre-v3 single-page settings so
 * behavior is unchanged; only the location moved.
 */

/** Speed options in ONE row (fixes the old wrapping layout). */
const SPEED_OPTIONS: readonly SegmentOption<number>[] = DEFAULT_SPEED_OPTIONS.map((rate) => ({
  value: rate,
  label: `${rate}x`,
}));

export function PlaybackGroup(): React.JSX.Element {
  const muted = useSettingsStore((s) => s.muted);
  const muteOnLaunch = useSettingsStore((s) => s.muteOnLaunch);
  const hapticsEnabled = useSettingsStore((s) => s.hapticsEnabled);
  const hideWatched = useSettingsStore((s) => s.hideWatched);
  const defaultSpeed = useSettingsStore((s) => s.defaultSpeed);

  const setMuted = useSettingsStore((s) => s.setMuted);
  const setMuteOnLaunch = useSettingsStore((s) => s.setMuteOnLaunch);
  const setHapticsEnabled = useSettingsStore((s) => s.setHapticsEnabled);
  const setHideWatched = useSettingsStore((s) => s.setHideWatched);
  const setDefaultSpeed = useSettingsStore((s) => s.setDefaultSpeed);

  return (
    <SettingsSection title={strings.playbackSection}>
      <SettingRow
        icon="volume-medium"
        label={strings.muteSetting}
        hint={strings.muteSettingHint}
        variant="switch"
        value={muted}
        onValueChange={(next) => void setMuted(next)}
      />
      <SettingRow
        icon="volume-off-outline"
        label={strings.muteOnLaunch}
        hint={strings.muteOnLaunchHint}
        variant="switch"
        value={muteOnLaunch}
        onValueChange={(next) => void setMuteOnLaunch(next)}
      />
      <SettingRow
        icon="pulse"
        label={strings.hapticsSetting}
        hint={strings.hapticsSettingHint}
        variant="switch"
        value={hapticsEnabled}
        onValueChange={(next) => void setHapticsEnabled(next)}
      />
      <SettingRow
        icon="eye-off-outline"
        label={strings.hideWatchedSetting}
        hint={strings.hideWatchedSettingHint}
        variant="switch"
        value={hideWatched}
        onValueChange={(next) => void setHideWatched(next)}
      />
      <SettingRow
        icon="speedometer"
        label={strings.defaultSpeedSetting}
        hint={strings.defaultSpeedSettingHint}
        variant="info"
        last
      />
      <SegmentedControl
        options={SPEED_OPTIONS}
        selected={defaultSpeed}
        onSelect={(rate) => void setDefaultSpeed(rate as DefaultSpeed)}
      />
    </SettingsSection>
  );
}
