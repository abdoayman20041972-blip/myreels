import { useSettingsStore, DEFAULT_SPEED_OPTIONS } from '@/state/settingsStore';
import type { DefaultSpeed } from '@/domain/playbackRate';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { SegmentedControl, type SegmentOption } from '@/features/settings/SegmentedControl';
import { strings } from '@/ui/strings.ar';

/**
 * v3.1 — settings sub-page body: التشغيل (sound, haptics, hide-watched,
 * default speed).
 *
 * The mute row is a LIVE SESSION toggle now (not a persisted preference):
 * the app always starts muted, the volume keys / this switch release the
 * sound once, and only a full app kill brings the silence back.
 */

/** Speed options in ONE row (fixes the old wrapping layout). */
const SPEED_OPTIONS: readonly SegmentOption<number>[] = DEFAULT_SPEED_OPTIONS.map((rate) => ({
  value: rate,
  label: `${rate}x`,
}));

export function PlaybackGroup(): React.JSX.Element {
  const muted = useSettingsStore((s) => s.muted);
  const hapticsEnabled = useSettingsStore((s) => s.hapticsEnabled);
  const hideWatched = useSettingsStore((s) => s.hideWatched);
  const defaultSpeed = useSettingsStore((s) => s.defaultSpeed);
  const autoScrollEnabled = useSettingsStore((s) => s.autoScrollEnabled);
  const pipEnabled = useSettingsStore((s) => s.pipEnabled);

  const setMuted = useSettingsStore((s) => s.setMuted);
  const setHapticsEnabled = useSettingsStore((s) => s.setHapticsEnabled);
  const setHideWatched = useSettingsStore((s) => s.setHideWatched);
  const setDefaultSpeed = useSettingsStore((s) => s.setDefaultSpeed);
  const setAutoScrollEnabled = useSettingsStore((s) => s.setAutoScrollEnabled);
  const setPipEnabled = useSettingsStore((s) => s.setPipEnabled);

  return (
    <SettingsSection title={strings.playbackSection}>
      <SettingRow
        icon="volume-medium"
        label={strings.muteSetting}
        hint={strings.muteSessionHint}
        variant="switch"
        value={muted}
        onValueChange={(next) => setMuted(next)}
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
      {/* v6.0 — auto-scroll: advance to the next reel when the current one
          ends instead of looping it. */}
      <SettingRow
        icon="arrow-down-circle-outline"
        label={strings.autoScrollSetting}
        hint={strings.autoScrollSettingHint}
        variant="switch"
        value={autoScrollEnabled}
        onValueChange={(next) => void setAutoScrollEnabled(next)}
      />
      {/* v6.1 — picture-in-picture: the video shrinks into a floating window
          when the app goes to the background (Android 12+). */}
      <SettingRow
        icon="expand-outline"
        label={strings.pipSetting}
        hint={strings.pipSettingHint}
        variant="switch"
        value={pipEnabled}
        onValueChange={(next) => void setPipEnabled(next)}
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
