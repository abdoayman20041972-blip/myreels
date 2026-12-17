import { useCallback, useEffect, useState } from 'react';
import { toError } from '../domain/toError';
import { AppState, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { loadAppFonts } from '@/services/appFonts';
import { useScreenCapturePolicy } from '@/ui/useScreenCapturePolicy';
import { ErrorBoundary } from '@/ui/ErrorBoundary';
import { appendErrorLog } from '@/ui/errorLog';
import { AppDialogHost } from '@/ui/AppDialogHost';
import { ToastHost } from '@/ui/Toast';
import { colors, isDark } from '@/ui/theme';
import { openDatabase } from '@/data/db';
import { getSetting } from '@/data/settingsRepo';
import {
  DISK_CACHE_SETTING_KEY,
  setVaultThumbDiskCacheEnabled,
  wipeVaultThumbDiskCache,
} from '@/services/vaultThumbCache';
import { useLibraryStore } from '@/state/libraryStore';
import { useUserFoldersStore } from '@/state/userFoldersStore';
import { useFolderOverridesStore } from '@/state/folderOverridesStore';
import { useSelectionCapStore } from '@/state/selectionCapStore';
import { useLeakStore } from '@/state/leakStore';
import { useLockStore } from '@/state/lockStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { useVaultStore } from '@/state/vaultStore';
import { strings } from '@/ui/strings.ar';
import { PermissionScreen } from '@/features/onboarding/PermissionScreen';
import { LimitedAccessBanner } from '@/features/onboarding/LimitedAccessBanner';
import { AppLockGate } from '@/features/security/AppLockGate';
import { FacadeGate } from '@/features/security/FacadeGate';
import { facadeCovering, useFacadeStore } from '@/state/facadeStore';
import { loadFacadeEnabled } from '@/services/facadeSettings';
import { shouldEngageFacade } from '@/domain/facadeLaunch';
import { getAppIcon } from '@/services/appIcon';
import { readVideoPermission } from '@/services/permissions';
import { startSyncListeners } from '@/services/mediaSync';
import { migrateHiddenToVaultIfNeeded } from '@/services/vaultMigration';
import { recoverPendingGalleryDeletes } from '@/services/deleteRecovery';
import { cancelHeldDiscards, sweepHeldOriginals } from '@/services/originalHold';
import {
  autoEncryptSweep,
  getAutoEncryptEnabled,
  resumeHiddenEncryptQueue,
  purgeEncryptedThumbnails,
} from '@/services/videoEncryption';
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
import {
  isAutoClearPlayCacheEnabled,
  loadPlaybackCacheConfig,
} from '@/services/playbackWindow';
import { warmFirstVideoBeforeUnlock } from '@/services/warmBeforeUnlock';
import { purgeLegacyDownloads } from '@/services/legacyDownloadRemoval';
import {
  clearDecryptedUriCache,
  purgeViewerDisplayCache,
  sweepVaultTempFiles,
} from '@/services/vaultCrypto';

SplashScreen.preventAutoHideAsync().catch(() => {});

startReduceMotionWatcher();

export default function RootLayout() {
  const [fontsReady, setFontsReady] = useState(false);
  const [booted, setBooted] = useState(false);
  const permission = useSettingsStore((s) => s.permission);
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
        // Fonts load before anything renders. A failure must never strand
        // the app on the splash: the system font is the floor.
        try {
          await loadAppFonts();
        } catch (fontError) {
          appendErrorLog({
            message: `[boot] font load failed (${(fontError as Error).message})`,
          });
        }
        setFontsReady(true);
        // v2.1 — decide the cold-start lock BEFORE any content renders, so
        // nothing flashes behind the gate.
        // v6.9 — the method model: the lock only engages when a method is
        // actually configured (a bare enabled flag with no method must never
        // brick the boot behind an unanswerable gate).
        const boot = useSettingsStore.getState();
        // Disguise: decided from the launcher icon BEFORE any content renders.
        // The async read happens FIRST and the facade is engaged in the SAME
        // synchronous step as the lock: locking first left a window where the
        // lock gate saw "locked, no facade" and fired the fingerprint prompt
        // on top of the fake app.
        const facadeKind = shouldEngageFacade({
          enabled: await loadFacadeEnabled(),
          icon: getAppIcon(),
          lockEnabled: boot.appLockEnabled,
          lockMethod: boot.appLockMethod,
        });
        if (facadeKind != null) {
          useFacadeStore.getState().engage(facadeKind);
        }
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
          // 8.2.0 — the user's names/order for the device folders.
          await useFolderOverridesStore.getState().hydrate();
          // 8.2.0 — the multi-select batch size.
          await useSelectionCapStore.getState().hydrate();
          // 8.2.0 — the gallery-leak registry: the folder grid's amber shield
          // and the video's More sheet both read it, so it must be loaded
          // before the first screen draws (the folders banner used to be the
          // only reader, and it hydrated itself).
          await useLeakStore.getState().hydrate();
          await clearShareCache();
          // 8.2.0 — the prepared plaintext thumbnail cache for «الصور الخاصة»
          // (OFF by default): nothing plaintext survives a process death, so
          // the boot wipes it and then honours the one settings flag.
          wipeVaultThumbDiskCache();
          try {
            const db = await openDatabase();
            const flag = await getSetting(db, DISK_CACHE_SETTING_KEY);
            setVaultThumbDiskCacheEnabled(flag === '1');
          } catch {
            // no flag = off
          }
          // 8.2.0 — the boot wipe runs FIRST, then the warm-up. Warming before
          // it would be undone by it: the boot clean deletes every decrypted
          // temp (and a forced wipe also fires the listeners that drop the
          // window), so the file the warm-up just started writing would be the
          // first thing it removed.
          cleanPlaybackTemp();
          // 8.3.0 — the playback-cache policy is a setting now, so it must be
          // loaded BEFORE anything decrypts: the warm-up below reads its cap
          // from it (0 = nothing is prepared behind the lock screen).
          await loadPlaybackCacheConfig();
          // Decryption only: the plaintext is prepared behind the lock screen,
          // and nothing plays or makes a sound until the password is in.
          warmFirstVideoBeforeUnlock();
          startSyncListeners();
          // v3.5 — vault listing for the folders-tab cards (photos/files).
          // Pure sandbox directory reads: no scanner, no auto-import — the
          // vault fills ONLY through its in-screen add button.
          useVaultStore.getState().refreshAll();
        } catch (backgroundError) {
          const err =
            backgroundError instanceof Error ? backgroundError : new Error(String(backgroundError));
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
          void getAutoEncryptEnabled().then((on) => (on ? autoEncryptSweep() : undefined));
        });
        // Finish any encrypt-on-hide ids an interrupted pass left queued.
        // Scoped to the persisted queue: existing media is never migrated.
        scheduleBootTask(22000, () => {
          void resumeHiddenEncryptQueue();
        });
        scheduleBootTask(8000, () => {
          void sweepHeldOriginals();
        });
        scheduleBootTask(3000, () => {
          void purgeExpiredTrash();
        });
        scheduleBootTask(6000, () => {
          if (facadeCovering()) {
            return; // no system dialogs from under a fake app
          }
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
          if (facadeCovering()) {
            return;
          }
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
        // No-plaintext-trace rule: drop cached thumbnails of encrypted rows
        // (older builds generated one right before encrypting). Idempotent.
        scheduleBootTask(17000, () => {
          void purgeEncryptedThumbnails();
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
        // A failed boot must still get the fonts up: the error path renders
        // the permission screen, and text needs a family.
        if (!cancelled) {
          try {
            await loadAppFonts();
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
  // The setting is the ONLY decider; the disguise no longer forces it.
  useScreenCapturePolicy();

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
        // Full-review fix 4 — the viewer's decrypted DISPLAY files used to
        // survive until the viewer closed or the next boot; backgrounding
        // purges them like the in-memory layer above.
        purgeViewerDisplayCache();
        sweepVaultTempFiles();
        // Full-review fix 4 — decrypted PLAYBACK temps (cache/myreels-play)
        // used to be wiped only on boot or lock-on-resume. Force-wipe them
        // here too; the playback window re-decrypts on return, exactly like
        // after a lock. Exception: a LIVE PiP window keeps playing while
        // backgrounded, so its temp must stay.
        // 8.3.0 — this wipe is now the `auto_clear_play_cache_on_exit` setting
        // (default ON, i.e. exactly the old behaviour). With it OFF the temps
        // survive a short app switch so playback resumes instantly, at the cost
        // of plaintext sitting in cache/myreels-play until the next lock, the
        // next launch (the boot sweep) or a manual clear.
        if (
          isAutoClearPlayCacheEnabled() &&
          !isPipLive(Date.now(), useUiStore.getState())
        ) {
          cleanPlaybackTemp(null, true);
        }
        cancelHeldDiscards(); // the deferred held-file verification yields to the background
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
          if (
            isPipFlagStale(AppState.currentState ?? 'background', useUiStore.getState().pipActive)
          ) {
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
          <Stack.Screen name="held-files" />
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
      <KeyboardProvider statusBarTranslucent navigationBarTranslucent>
        <SafeAreaProvider>
          {/* v5.7 — the lock gate and the toast host sit ABOVE the error
            boundary: a render crash used to unmount them along with the
            crashed content, leaving a locked app with no unlock UI and no
            way to show a toast about the crash. */}
          <View style={{ flex: 1, backgroundColor: colors.background }}>
            <ErrorBoundary>
              <StatusBar style={isDark ? 'light' : 'dark'} />
              {renderContent()}
            </ErrorBoundary>
            <AppLockGate />
            <FacadeGate />
            <ToastHost />
            <AppDialogHost />
          </View>
        </SafeAreaProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
