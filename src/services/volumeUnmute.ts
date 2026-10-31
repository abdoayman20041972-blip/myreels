import { VolumeManager } from 'react-native-volume-manager';
import { useSettingsStore } from '@/state/settingsStore';

/**
 * v3.1 — "raise or lower the volume to turn the sound on".
 *
 * One process-wide volume listener, started once from the root layout. Any
 * GENUINE hardware volume change (up OR down) while the session is muted
 * unmutes it. That is the whole policy:
 *
 * - the session starts muted on every cold start,
 * - the first volume press (either direction) releases the sound,
 * - nothing ever re-mutes it — no background stint, no tab switch, no dialog —
 *   only killing the app completely starts the next muted session.
 *
 * (The v2.3.2 arming model is gone with the resume re-mute it served.)
 */

let started = false;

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
        if (Math.abs(r.volume - base) < 0.001) {
          return; // echo of the initial read, not a real key press
        }
        base = r.volume;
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
  };
}
