import { useCallback, useEffect, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import {
  Cairo_400Regular,
  Cairo_600SemiBold,
  Cairo_700Bold,
  useFonts,
} from '@expo-google-fonts/cairo';
import { ErrorBoundary } from '@/ui/ErrorBoundary';
import { appendErrorLog } from '@/ui/errorLog';
import { ToastHost } from '@/ui/Toast';
import { colors } from '@/ui/theme';
import { openDatabase } from '@/data/db';
import { useLibraryStore } from '@/state/libraryStore';
import { useLockStore } from '@/state/lockStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { strings } from '@/ui/strings.ar';
import { PermissionScreen } from '@/features/onboarding/PermissionScreen';
import { LimitedAccessBanner } from '@/features/onboarding/LimitedAccessBanner';
import { AppLockGate } from '@/features/security/AppLockGate';
import { readVideoPermission } from '@/services/permissions';
import { startSyncListeners } from '@/services/mediaSync';
import { runDailyCleanupIfNeeded } from '@/services/videoDelete';
import { startUnmuteOnVolumeChange } from '@/services/volumeUnmute';
import { clearShareCache } from '@/services/share';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Cairo_400Regular,
    Cairo_600SemiBold,
    Cairo_700Bold,
  });
  const [booted, setBooted] = useState(false);
  const hydrated = useLibraryStore((s) => s.hydrated);
  const permission = useSettingsStore((s) => s.permission);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await openDatabase();
        await useSettingsStore.getState().hydrate();
        // v2.1 — decide the cold-start lock BEFORE any content renders, so
        // nothing flashes behind the gate.
        useLockStore.getState().setLocked(useSettingsStore.getState().appLockEnabled);
        await useLibraryStore.getState().hydrate();
        await readVideoPermission();
        await clearShareCache();
        startSyncListeners();
        // v2.2 — daily auto-delete of fully-watched files (opt-in setting).
        // A short delay lets the UI settle first; the result toast then has
        // a mounted ToastHost to appear in.
        setTimeout(() => {
          void runDailyCleanupIfNeeded().then((result) => {
            if (result.ran && result.outcome === 'ok' && result.deleted > 0) {
              useUiStore
                .getState()
                .showToast(`${result.deleted} ${strings.dailyDeleteDoneToast}`);
            }
          });
        }, 4000);
      } catch (error) {
        if (__DEV__) {
          console.warn('[boot] failed', error);
        }
        // F18: boot failures (db/hydrate/permission) must be visible in the
        // shareable diagnostic log — a silent catch once hid the fact that
        // startSyncListeners() below never ran, so the library stayed empty.
        const err = error instanceof Error ? error : new Error(String(error));
        appendErrorLog({
          message: `[boot] ${err.message}`,
          stack: err.stack,
          at: Date.now(),
        });
      } finally {
        if (!cancelled) {
          setBooted(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (booted && fontsLoaded) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [booted, fontsLoaded]);

  const showApp = booted && permission?.granted === true;
  const muteOnLaunch = useSettingsStore((s) => s.muteOnLaunch);

  // v2.1 — "start muted until I change the volume": the first real hardware
  // volume change releases the forced launch-mute (once per launch).
  useEffect(() => {
    if (!showApp || !muteOnLaunch) {
      return undefined;
    }
    return startUnmuteOnVolumeChange();
  }, [showApp, muteOnLaunch]);

  const renderContent = useCallback(() => {
    if (!booted || !fontsLoaded) {
      return null;
    }
    if (!showApp) {
      const denied = permission != null && !permission.granted && !permission.canAskAgain;
      return (
        <PermissionScreen
          denied={denied}
          onRequest={() => {
            void import('@/services/permissions').then((m) => m.requestVideoPermission());
          }}
          onOpenSettings={() => {
            void import('@/services/permissions').then((m) => m.openSystemSettings());
          }}
        />
      );
    }
    return (
      <>
        {permission?.limited ? <LimitedAccessBanner /> : null}
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
          }}
        >
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="folder/[id]" />
          <Stack.Screen name="feed/[scope]" />
          <Stack.Screen name="hidden" />
          <Stack.Screen name="comments-history" />
        </Stack>
      </>
    );
  }, [booted, fontsLoaded, showApp, permission?.limited]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ErrorBoundary>
          <StatusBar style="light" />
          {renderContent()}
          <AppLockGate />
          <ToastHost />
        </ErrorBoundary>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
