import { SettingsSection } from '@/features/settings/SettingsSection';
import { SettingRow } from '@/features/settings/SettingRow';
import { strings } from '@/ui/strings.ar';
import { tints } from '@/ui/theme';

/**
 * v3.0 — settings sub-page body: الإيماءات.
 * v6.8.1 — the per-gesture hints retired settings-wide.
 *
 * v6.10.2 (S-08) — EXPLAINED: the four reference rows sit under a
 * «دليل الإيماءات» card where each gesture carries its FUNCTION as a
 * live-value badge («إعجاب بالفيديو», «تسريع 2x مؤقتًا»…).
 *
 * v8.1.1 — the edge brightness/volume SWITCH is gone with the feature it
 * controlled, so the «الإيماءات» card that held only that switch is gone
 * too: the guide card is the whole page now.
 */
export function GesturesGroup(): React.JSX.Element {
  return (
    <>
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
