import * as Haptics from 'expo-haptics';

/** Light impact — like toggle. */
export function hapticLight(): void {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/** Success notification — share complete. */
export function hapticSuccess(): void {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

/** Subtle selection tick — sheet options. */
export function hapticSelect(): void {
  Haptics.selectionAsync().catch(() => {});
}
