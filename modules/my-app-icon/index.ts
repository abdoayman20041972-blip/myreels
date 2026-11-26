import { requireOptionalNativeModule } from 'expo-modules-core';

export type AppIconKey = 'default' | 'calculator' | 'notes' | 'weather';

type Native = {
  getIcon(): AppIconKey;
  setIcon(key: AppIconKey): boolean;
};

/** null in Jest, Expo Go and builds made before this module existed. */
export const MyAppIcon = requireOptionalNativeModule<Native>('MyAppIcon');
