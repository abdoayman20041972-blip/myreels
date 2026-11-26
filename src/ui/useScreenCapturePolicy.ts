import { useEffect } from 'react';
import * as ScreenCapture from 'expo-screen-capture';
import { useSettingsStore } from '@/state/settingsStore';

/**
 * The screenshot toggle is the ONLY thing that decides FLAG_SECURE:
 * on  -> the app renders black in screenshots, recording and mirroring;
 * off -> the user can capture anything, no matter which screen is showing.
 * (An earlier version also forced protection whenever the disguise was on,
 * which made capture impossible even with the setting off.)
 */
export function useScreenCapturePolicy(): void {
  const blockScreenshots = useSettingsStore((s) => s.blockScreenshots);
  useEffect(() => {
    if (blockScreenshots) {
      ScreenCapture.preventScreenCaptureAsync().catch(() => {});
    } else {
      ScreenCapture.allowScreenCaptureAsync().catch(() => {});
    }
  }, [blockScreenshots]);
}
