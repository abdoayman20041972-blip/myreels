import { VolumeManager } from 'react-native-volume-manager';
import { useSettingsStore } from '@/state/settingsStore';

/**
 * v2.1 — "start muted until I change the volume".
 *
 * Starts listening; returns a stop function. Unmutes ONCE per launch on the
 * first real volume change (hardware keys), so the forced launch-mute cannot
 * be defeated by OS volume notifications but a genuine user press releases it.
 */
export function startUnmuteOnVolumeChange(): () => void {
  let stopped = false;
  let armed = true;
  let base: number | null = null;
  let sub: { remove: () => void } | null = null;
  void (async () => {
    try {
      const v = await VolumeManager.getVolume();
      base = typeof v === 'number' ? v : v.volume;
      if (stopped) {
        return;
      }
      sub = VolumeManager.addVolumeListener((r: { volume: number }) => {
        if (base == null) {
          base = r.volume;
          return;
        }
        if (!armed || Math.abs(r.volume - base) < 0.001) {
          return;
        }
        base = r.volume;
        armed = false;
        if (useSettingsStore.getState().muted) {
          void useSettingsStore.getState().setMuted(false);
        }
      });
    } catch {
      /* best effort: the in-app mute button still works regardless */
    }
  })();
  return () => {
    stopped = true;
    sub?.remove();
    sub = null;
  };
}
