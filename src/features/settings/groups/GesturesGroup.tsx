import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { useSettingsStore } from '@/state/settingsStore';
import { strings } from '@/ui/strings.ar';
import { tints } from '@/ui/theme';

/**
 * v3.0 — settings sub-page body: الإيماءات.
 * v3.2 — the edge-gesture control (brightness / volume) is a live toggle.
 * v6.8.1 — the per-gesture hints retired settings-wide.
 *
 * v6.10.2 (S-08) — SPLIT + EXPLAINED: the edge-gesture SWITCH lives in its
 * own «الإيماءات» card now, and the four reference rows moved under a
 * «دليل الإيماءات» card where each gesture carries its FUNCTION as a
 * live-value badge («إعجاب بالفيديو», «تسريع 2x مؤقتًا»…). Before, the
 * four bare two-word rows sat in the SAME card as the only real control
 * and read like broken settings with missing toggles.
 */
export function GesturesGroup(): React.JSX.Element {
  const edgeGesturesEnabled = useSettingsStore((s) => s.edgeGesturesEnabled);
  return (
    <>
      <SettingsSection title={strings.gesturesSection}>
        <SettingRow
          icon="sunny"
          tint={tints.amber}
          label={strings.edgeGesturesSetting}
          variant="switch"
          value={edgeGesturesEnabled}
          onValueChange={(on) => void useSettingsStore.getState().setEdgeGesturesEnabled(on)}
          last
        />
      </SettingsSection>

      <SettingsSection title={strings.gesturesGuideSection}>
        <SettingRow
          icon="heart-outline"
          tint={tints.pink}
          label={strings.gestureDoubleTapTitle}
          valueText={strings.gestureDoubleTapDesc}
        />
        <SettingRow
          icon="play-forward"
          tint={tints.cyan}
          label={strings.gestureHoldTitle}
          valueText={strings.gestureHoldDesc}
        />
        <SettingRow
          icon="swap-horizontal"
          tint={tints.violet}
          label={strings.gestureSeekTitle}
          valueText={strings.gestureSeekDesc}
        />
        <SettingRow
          icon="expand"
          tint={tints.blue}
          label={strings.gesturePinchTitle}
          valueText={strings.gesturePinchDesc}
          last
        />
      </SettingsSection>
    </>
  );
}
