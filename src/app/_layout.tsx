import { useCallback, useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as ScreenCapture from 'expo-screen-capture';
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
import { useVaultStore } from '@/state/vaultStore';
import { strings } from '@/ui/strings.ar';
import { PermissionScreen } from '@/features/onboarding/PermissionScreen';
import { LimitedAccessBanner } from '@/features/onboarding/LimitedAccessBanner';
import { AppLockGate } from '@/features/security/AppLockGate';
import { readVideoPermission } from '@/services/permissions';
import { startSyncListeners } from '@/services/mediaSync';
import { runDailyCleanupIfNeeded } from '@/services/videoDelete';
import { migrateHiddenToVaultIfNeeded } from '@/services/vaultMigration';
import { recoverPendingGalleryDeletes } from '@/services/deleteRecovery';
import { sweepOrphanPrivateFiles } from '@/services/privateFileSweep';
import { startVolumeUnmuteListener } from '@/services/volumeUnmute';
import { clearShareCache } from '@/services/share';
import { purgeLegacyDownloads } from '@/services/legacyDownloadRemoval';
import { purgeViewerDisplayCache } from '@/services/vaultCrypto';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Cairo_400Regular,
    Cairo_600SemiBold,
    Cairo_700Bold,
  });
  const [booted, setBooted] = useState(false);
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
        // v6.0 — the download feature is GONE: purge the legacy downloads
        // folder rows and wipe the app-private myreels-downloads directory
        // BEFORE the library hydrates, so the in-memory store never carries
        // a row whose file was just wiped.
        await purgeLegacyDownloads();
        // v6.2 — wipe any decrypted display files a crashed/killed run left
        // in the cache dir (the in-run purges below cover the normal exits).
        purgeViewerDisplayCache();
        await useLibraryStore.getState().hydrate();
        await readVideoPermission();
        await clearShareCache();
        startSyncListeners();
        // v3.5 — vault listing for the folders-tab cards (photos/files).
        // Pure sandbox directory reads: no scanner, no auto-import — the
        // vault fills ONLY through its in-screen add button.
        useVaultStore.getState().refreshAll();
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
        // v3.2 — finish any INTERRUPTED batch delete: rows already private
        // whose gallery originals may still be alive (the process died while
        // the system confirm dialog was up). One guarded dialog at most; a
        // denial retries on the next boot.
        setTimeout(() => {
          void recoverPendingGalleryDeletes().then((cleaned) => {
            if (cleaned > 0) {
              useUiStore
                .getState()
                .showToast(strings.leakRecoveredToast.replace('%1', String(cleaned)));
            }
          });
        }, 6000);
        // v2.4 — one-time move of PRE-EXISTING hidden videos into the app
        // vault: before this version "hidden" was a UI flag and the files
        // stayed in the phone gallery. Runs after the recovery so a single
        // system delete-dialog never stacks on top of another; a denial is
        // remembered for 3 days before asking again.
        setTimeout(() => {
          void migrateHiddenToVaultIfNeeded().then((result) => {
            if (result.moved > 0) {
              useUiStore.getState().showToast(strings.vaultMigratedToast);
            }
          });
        }, 11000);
        // v3.3 — sweep private-area files NO row references (crashed ops,
        // rolled-back hides): pure sandbox cleanup, silent, no dialog, with
        // a 60 s grace window so in-flight writes are never touched.
        setTimeout(() => {
          void sweepOrphanPrivateFiles();
        }, 16000);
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

  // v4.2 — SUPER SECURITY (FLAG_SECURE): while the setting is on (default),
  // the app content renders BLACK in screenshots, screen recording and
  // screen mirroring. Toggling it off lets the user screenshot reels again.
  const blockScreenshots = useSettingsStore((s) => s.blockScreenshots);
  useEffect(() => {
    if (blockScreenshots) {
      ScreenCapture.preventScreenCaptureAsync().catch(() => {});
    } else {
      ScreenCapture.allowScreenCaptureAsync().catch(() => {});
    }
  }, [blockScreenshots]);

  const showApp = booted && permission?.granted === true;

  // v3.1 — "start muted until I touch the volume": one process-wide volume
  // listener for the WHOLE app life. The session starts muted on every cold
  // start; the first genuine volume press (up or down) releases the sound,
  // and NOTHING re-mutes it afterwards — no background stint, no tab switch,
  // no system dialog. Only killing the app completely starts the next
  // muted session (the state lives in memory, never in the DB).
  useEffect(() => {
    if (!showApp) {
      return undefined;
    }
    return startVolumeUnmuteListener();
  }, [showApp]);

  // v6.2 — privacy: the vault viewer's decrypted display files live only in
  // the app-private cache; they are wiped whenever the app leaves the
  // foreground (the lock gate wipes them again when it engages).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        purgeViewerDisplayCache();
      }
    });
    return () => sub.remove();
  }, []);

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
          {/* v3.5 — app-private vaults (الصور/الملفات الخاصة). */}
          <Stack.Screen name="vault/[kind]" />
          <Stack.Screen name="comments-history" />
          {/* v3.0 — settings sub-pages (الأقسام). */}
          <Stack.Screen name="settings/[group]" />
        </Stack>
      </>
    );
  }, [booted, fontsLoaded, showApp, permission?.limited]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {/* v5.7 — the lock gate and the toast host sit ABOVE the error
            boundary: a render crash used to unmount them along with the
            crashed content, leaving a locked app with no unlock UI and no
            way to show a toast about the crash. */}
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <ErrorBoundary>
            <StatusBar style="light" />
            {renderContent()}
          </ErrorBoundary>
          <AppLockGate />
          <ToastHost />
        </View>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
