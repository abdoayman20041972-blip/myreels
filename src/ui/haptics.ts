import * as Haptics from 'expo-haptics';
import { useSettingsStore } from '@/state/settingsStore';

/** Read synchronously — call sites are fire-and-forget. */
function hapticsOn(): boolean {
  return useSettingsStore.getState().hapticsEnabled;
}

/** Light impact — like toggle. */
export function hapticLight(): void {
  if (!hapticsOn()) {
    return;
  }
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/** Success notification — share complete. */
export function hapticSuccess(): void {
  if (!hapticsOn()) {
    return;
  }
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

/** Subtle selection tick — sheet options. */
export function hapticSelect(): void {
  if (!hapticsOn()) {
    return;
  }
  Haptics.selectionAsync().catch(() => {});
}

/** v6.1 — error notification (wrong PIN, failed action). */
export function hapticError(): void {
  if (!hapticsOn()) {
    return;
  }
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
}
