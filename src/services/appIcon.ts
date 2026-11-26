import { MyAppIcon, type AppIconKey } from '../../modules/my-app-icon';

export type { AppIconKey };
export const APP_ICON_KEYS: readonly AppIconKey[] = ['default', 'calculator', 'notes', 'weather'];

/** False in builds that do not carry the native module (old builds, Jest). */
export function isAppIconSupported(): boolean {
  return MyAppIcon != null;
}

export function getAppIcon(): AppIconKey {
  try {
    const key = MyAppIcon?.getIcon();
    return key && APP_ICON_KEYS.includes(key) ? key : 'default';
  } catch {
    return 'default';
  }
}

/** Icon + launcher name only. Data and settings are untouched. */
export function setAppIcon(key: AppIconKey): boolean {
  try {
    return MyAppIcon?.setIcon(key) === true;
  } catch {
    return false;
  }
}
