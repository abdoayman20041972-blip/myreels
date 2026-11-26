import { useSettingsStore } from '@/state/settingsStore';

export { accentInk, withAlpha } from '@/ui/theme';

/** The user's accent color (a preset hex). Falls back to the theme default
 *  until the settings hydrate. */
export const useAccent = (): string => useSettingsStore((s) => s.accentColor);
