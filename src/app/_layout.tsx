import { useCallback, useEffect, useRef, useState } from 'react';
import { toError } from '../domain/toError';
import { AppState, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as ScreenCapture from 'expo-screen-capture';
import { loadAppFonts } from '@/services/appFonts';
import { ErrorBoundary } from '@/ui/ErrorBoundary';
import { appendErrorLog } from '@/ui/errorLog';
import { AppDialogHost } from '@/ui/AppDialogHost';
import { ToastHost } from '@/ui/Toast';
import { colors } from '@/ui/theme';
import { openDatabase } from '@/data/db';
import { useLibraryStore } from '@/state/libraryStore';
import { useUserFoldersStore } from '@/state/userFoldersStore';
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
import { migrateHiddenToVaultIfNeeded } from '@/services/vaultMigration';
import { recoverPendingGalleryDeletes } from '@/services/deleteRecovery';
import { autoEncryptSweep } from '@/services/videoEncryption';
import { purgeExpiredTrash } from '@/services/trash';
import { sweepOrphanPrivateFiles } from '@/services/privateFileSweep';
import { startVolumeUnmuteListener } from '@/services/volumeUnmute';
import { enforceAudioPolicy, pauseAllPlayers } from '@/services/playerRegistry';
import {
  BACKGROUND_SWEEP_INTERVAL_MS,
  STALE_PIP_AFTER_ACTIVE_MS,
  isPipFlagStale,
  isPipLive,
  shouldSweepSilent,
} from '@/domain/audioGate';
import { startReduceMotionWatcher } from '@/ui/reduceMotion';
import { clearShareCache } from '@/services/share';
import { cleanPlaybackTemp } from '@/services/videoCrypto';
import { purgeLegacyDownloads } from '@/services/legacyDownloadRemoval';
import {
  clearDecryptedUriCache,
  purgeViewerDisplayCache,
  sweepVaultTempFiles,
} from '@/services/vaultCrypto';

SplashScreen.preventAutoHideAsync().catch(() => {});

startReduceMotionWatcher();

export default function RootLayout() {
  // v6.4 — FONT CUSTOMIZATION: fonts load from the SELECTED family (settings
  // → المظهر ← خط التطبيق) instead of a hardcoded useFonts(Cairo). The
  // canonical family names every style references stay the same — the
  // selected family's files are registered UNDER those names (see
  // services/appFonts). The splash stays up until both boot + fonts resolve.
  const [fontsReady, setFontsReady] = useState(false);
  const [booted, setBooted] = useState(false);
  const permission = useSettingsStore((s) => s.permission);
  // v6.5 — the FONT REMOUNT: the root re-mounts (key bump) after a successful
  // live font swap. Mounted Text views never re-resolve their fontFamily for
  // an unchanged style — the ONLY way every screen paints the new typeface is
  // a fresh mount, so the appearance screen bumps the tick once the native
  // re-registration succeeded. Session-only; 0 = never remount.
  const fontRemountTick = useSettingsStore((s) => s.fontRemountTick);

  // Deep-audit P1-1 — the «تم تطبيق الخط» toast fires only AFTER the remount
  // settles. bumpFontRemount tears the whole keyed tree down (the root
  // ToastHost included), so toasting from the dying AppearanceGroup raced the
  // remount. The ROOT LAYOUT survives the key change — watching the tick here
  // guarantees the toast lands in the NEW tree, wherever the reset navigation
  // leaves the user.
  const lastFontRemountTickRef = useRef(fontRemountTick);
  useEffect(() => {
    if (fontRemountTick !== lastFontRemountTickRef.current) {
      lastFontRemountTickRef.current = fontRemountTick;
      useUiStore.getState().showToast(strings.fontAppliedToast);
    }
  }, [fontRemountTick]);

  useEffect(() => {
    let cancelled = false;
    // Comprehensive-audit finding 4.5 — the four staggered maintenance
    // timers below were fire-and-forget: the cleanup could not cancel them,
    // so an unmount (tests, future re-parenting of the root layout) would
    // let them fire into a torn-down tree. Every timer id is now tracked and
    // cleared on unmount, and nothing is scheduled once the effect is
    // cancelled (boot raced past an unmount).
    const bootTimers: ReturnType<typeof setTimeout>[] = [];
    const scheduleBootTask = (delayMs: number, task: () => void): void => {
      if (cancelled) {
        return;
      }
      bootTimers.push(setTimeout(task, delayMs));
    };
    (async () => {
      try {
        await openDatabase();
        await useSettingsStore.getState().hydrate();
        // v6.4 — load the fonts BEFORE anything renders: the selected family
        // is only known after hydrate, so this slot is the earliest safe load
        // point (it overlaps the rest of the boot chain below). A failure
        // must never strand the app on the splash: fall back to Cairo, then
        // to whatever the system resolves (missing family = system font).
        try {
          await loadAppFonts(useSettingsStore.getState().fontFamily);
        } catch (fontError) {
          appendErrorLog({
            message: `[boot] font load failed (${(fontError as Error).message}) — falling back to Cairo`,
            });
          try {
            await loadAppFonts('cairo');
          } catch {
            /* system fallback — text still renders */
          }
        }
        setFontsReady(true);
        // v2.1 — decide the cold-start lock BEFORE any content renders, so
        // nothing flashes behind the gate.
        // v6.9 — the method model: the lock only engages when a method is
        // actually configured (a bare enabled flag with no method must never
        // brick the boot behind an unanswerable gate).
        const boot = useSettingsStore.getState();
        useLockStore.getState().setLocked(boot.appLockEnabled && boot.appLockMethod != null);
        // v6.5.1 — PHASE A FINISH: the permission snapshot (a fast native
        // read that gates `showApp`) is the LAST render-blocking step. The
        // app and the lock are interactive from HERE — the heavy chain below
        // (purges, the full library hydrate, vault listing) runs in the
        // BACKGROUND, so an instant PIN unlock no longer lands on a black
        // screen while it grinds (the real «six seconds to open the lock»:
        // the verify was already instant in v6.5 — the dead window was the
        // content behind the gate still waiting for the whole boot chain).
        await readVideoPermission();
        if (!cancelled) {
          setBooted(true);
        }
        /* ── v6.5.1 — Phase B (background): every step below may finish
         * AFTER the app is already on screen. Each group is individually
         * guarded — one failure logs itself and the rest still run (a
         * mid-chain throw used to abort the whole boot and leave the
         * library permanently empty). */
        try {
          // v6.0 — the download feature is GONE: purge the legacy downloads
          // folder rows and wipe the app-private myreels-downloads directory
          // BEFORE the library hydrates, so the in-memory store never
          // carries a row whose file was just wiped.
          await purgeLegacyDownloads();
          // v6.2 — wipe any decrypted display files a crashed/killed run
          // left in the cache dir (the in-run purges below cover the
          // normal exits).
          purgeViewerDisplayCache();
          // H-10 (تقرير المرحلة 6) — full wipe of the vault temp dir (age
          // 0 — nothing is in flight at boot) plus the LEGACY
          // myreels-tmp-* files pre-fix versions dropped in Paths.cache.
          sweepVaultTempFiles(0);
        } catch (purgeError) {
          const err = toError(purgeError);
          appendErrorLog({ message: `[boot:purge] ${err.message}`, stack: err.stack });
        }
        try {
          await useLibraryStore.getState().hydrate();
          // v6.5 — user-created folders («مجلداتي») hydrate right after the
          // library: their membership rows reference video ids only.
          await useUserFoldersStore.getState().hydrate();
          await clearShareCache();
          cleanPlaybackTemp();
          startSyncListeners();
          // v3.5 — vault listing for the folders-tab cards (photos/files).
          // Pure sandbox directory reads: no scanner, no auto-import — the
          // vault fills ONLY through its in-screen add button.
          useVaultStore.getState().refreshAll();
        } catch (backgroundError) {
          const err =
            backgroundError instanceof Error
              ? backgroundError
              : new Error(String(backgroundError));
          appendErrorLog({
            message: `[boot:background] ${err.message}`,
            stack: err.stack,
          });
        }
        // v3.2 — finish any INTERRUPTED batch delete: rows already private
        // whose gallery originals may still be alive (the process died while
        // the system confirm dialog was up). One guarded dialog at most; a
        // denial retries on the next boot.
        scheduleBootTask(20000, () => {
          void autoEncryptSweep();
        });
        scheduleBootTask(3000, () => {
          void purgeExpiredTrash();
        });
        scheduleBootTask(6000, () => {
          void recoverPendingGalleryDeletes().then((cleaned) => {
            if (cleaned > 0) {
              useUiStore
                .getState()
                .showToast(strings.leakRecoveredToast.replace('%1', String(cleaned)));
            }
          });
        });
        // v2.4 — one-time move of PRE-EXISTING hidden videos into the app
        // vault: before this version "hidden" was a UI flag and the files
        // stayed in the phone gallery. Runs after the recovery so a single
        // system delete-dialog never stacks on top of another; a denial is
        // remembered for 3 days before asking again.
        scheduleBootTask(11000, () => {
          void migrateHiddenToVaultIfNeeded().then((result) => {
            if (result.moved > 0) {
              useUiStore.getState().showToast(strings.vaultMigratedToast);
            }
          });
        });
        // v3.3 — sweep private-area files NO row references (crashed ops,
        // rolled-back hides): pure sandbox cleanup, silent, no dialog, with
        // a 60 s grace window so in-flight writes are never touched.
        scheduleBootTask(16000, () => {
          void sweepOrphanPrivateFiles();
        });
      } catch (error) {
        if (__DEV__) {
          console.error('[boot] failed', error);
        }
        // F18: boot failures (db/hydrate/permission) must be visible in the
        // shareable diagnostic log — a silent catch once hid the fact that
        // startSyncListeners() below never ran, so the library stayed empty.
        const err = toError(error);
        appendErrorLog({
          message: `[boot] ${err.message}`,
          stack: err.stack,
        });
        // v6.4 — a failed boot must still get the FONTS up (the flow above
        // loads them after hydrate, which may be the step that just threw):
        // the error path renders the permission screen, and text needs a
        // family. Cairo is the safe default; the system font is the floor.
        if (!cancelled) {
          try {
            await loadAppFonts('cairo');
          } catch {
            /* system fallback — text still renders */
          }
          setFontsReady(true);
        }
      } finally {
        if (!cancelled) {
          setBooted(true);
        }
      }
    })();
    return () => {
      cancelled = true;
      for (const timer of bootTimers) {
        clearTimeout(timer);
      }
    };
  }, []);

  useEffect(() => {
    if (booted && fontsReady) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [booted, fontsReady]);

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
  // H-04 (تقرير المرحلة 6) — the IN-MEMORY decrypted data-URI LRU is wiped
  // on backgrounding too now (clearDecryptedUriCache purges both layers):
  // with the app lock disabled the old listener left plaintext photo
  // strings resident in memory across backgrounding.
  // H-10 — the age-gated vault-temp sweep keeps every in-flight share
  // (younger than 5 min) alive while crash leftovers die.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        clearDecryptedUriCache();
        sweepVaultTempFiles();
      }
    });
    return () => sub.remove();
  }, []);

  // v7.0.0 — «الصوت يكمل بعد ما أطلع من التطبيق». The feed's own background
  // handling is one JS timer inside ONE screen, and it deliberately keeps
  // hands off while it believes a PiP window is up. Two ways that went wrong
  // for good: the PiP flag could be left stale (the stop callback never
  // arrived), and the timer lived in a screen that may not be mounted. This
  // root-level net is independent of both: while the app is hidden it keeps
  // sweeping EVERY live player silent unless a real PiP window is up, and it
  // clears a PiP flag that outlived its window.
  useEffect(() => {
    let sweep: ReturnType<typeof setInterval> | null = null;
    let staleTimer: ReturnType<typeof setTimeout> | null = null;
    const stopSweep = (): void => {
      if (sweep != null) {
        clearInterval(sweep);
        sweep = null;
      }
    };
    const stopStale = (): void => {
      if (staleTimer != null) {
        clearTimeout(staleTimer);
        staleTimer = null;
      }
    };
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        stopSweep();
        stopStale();
        staleTimer = setTimeout(() => {
          staleTimer = null;
          if (isPipFlagStale(AppState.currentState ?? 'background', useUiStore.getState().pipActive)) {
            useUiStore.getState().setPipActive(false);
          }
        }, STALE_PIP_AFTER_ACTIVE_MS);
        return;
      }
      stopStale();
      stopSweep();
      sweep = setInterval(() => {
        // v7.0.4 — the sweep trusts a VERIFIED PiP window only: a phantom
        // (optimistic, unconfirmed, expired) flag no longer exempts anyone.
        if (
          shouldSweepSilent(
            AppState.currentState ?? 'background',
            isPipLive(Date.now(), useUiStore.getState()),
          )
        ) {
          pauseAllPlayers();
        }
      }, BACKGROUND_SWEEP_INTERVAL_MS);
    });
    // v7.0.1 — the always-on watchdog (every 500 ms, foreground AND
    // background): silences any player playing where it must not.
    // v7.0.4 — it also EXPIRES a phantom PiP flag first: an unconfirmed arm
    // older than PIP_UNCONFIRMED_EXPIRY_MS means no window ever came (the
    // manual pre-Android-12 entry failed silently on this OEM — the promise
    // never rejected). Clearing it here re-runs the PiP-stop policy
    // (FeedScreen pauses everything and forbids resume-on-return) and ends
    // every hands-off exemption that was based on the phantom. Before this,
    // ONE stuck optimistic flag kept the audio alive over the home screen
    // FOREVER: the native pause had been skipped (autoEnter armed), the
    // sweep trusted the flag, and so did the watchdog.
    const watchdog = setInterval(() => {
      const ui = useUiStore.getState();
      if (ui.pipActive && !isPipLive(Date.now(), ui)) {
        ui.setPipActive(false);
      }
      enforceAudioPolicy();
    }, 500);
    return () => {
      sub.remove();
      stopSweep();
      stopStale();
      clearInterval(watchdog);
    };
  }, []);

  const renderContent = useCallback(() => {
    if (!booted || !fontsReady) {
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
          {/* v6.5 — user-created folder detail («مجلداتي»). */}
          <Stack.Screen name="user-folder/[id]" />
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
    // A-01 — depend on the whole `permission` snapshot: a denial that flips
    // only `canAskAgain` used to keep a stale render (the "ask again" button
    // stayed even after Android stopped showing the dialog).
  }, [booted, fontsReady, showApp, permission]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {/* v5.7 — the lock gate and the toast host sit ABOVE the error
            boundary: a render crash used to unmount them along with the
            crashed content, leaving a locked app with no unlock UI and no
            way to show a toast about the crash. */}
        {/* v6.5 — key={fontRemountTick}: a live font switch re-mounts the
            whole tree so every Text re-resolves its family natively. The
            navigation state resets with it — the fair, one-time price of a
            guaranteed app-wide typeface change. */}
        <View
          key={`font-${fontRemountTick}`}
          style={{ flex: 1, backgroundColor: colors.background }}
        >
          <ErrorBoundary>
            <StatusBar style="dark" />
            {renderContent()}
          </ErrorBoundary>
          <AppLockGate />
          <ToastHost />
          <AppDialogHost />
        </View>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
