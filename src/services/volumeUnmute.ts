import { VolumeManager } from 'react-native-volume-manager';
import { useSettingsStore } from '@/state/settingsStore';

/**
 * v2.3.2 — "muted until I touch the volume".
 *
 * One process-wide volume listener, started once from the root layout. It is
 * ARMED whenever the app must come back silent (cold start with
 * mute-on-launch, and every real return from the background). While armed,
 * the first genuine hardware volume change (up OR down) unmutes; the armed
 * flag then clears until the next arm. The listener itself keeps running.
 */

let armed = false;
let started = false;

/** Arms the "next real volume change unmutes" release. Idempotent. */
export function armUnmuteOnNextVolumeChange(): void {
  armed = true;
}

/**
 * Starts the process-wide volume listener (once; extra calls are no-ops).
 * Returns a stop function — in practice only tests use it.
 */
export function startVolumeUnmuteListener(): () => void {
  if (started) {
    return () => {};
  }
  started = true;
  let stopped = false;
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
    started = false;
    armed = false;
  };
}
