import { useEffect } from 'react';
import { AppState, BackHandler } from 'react-native';
import { CalculatorFacade } from '@/features/facade/CalculatorFacade';
import { NotesFacade } from '@/features/facade/NotesFacade';
import { WeatherFacade } from '@/features/facade/WeatherFacade';
import { isLockSuppressed } from '@/domain/lockLogic';
import { shouldEngageFacade } from '@/domain/facadeLaunch';
import { getAppIcon } from '@/services/appIcon';
import { authBusy } from '@/services/appLock';
import { facadeSecretMatches, tryFacadeSecret } from '@/services/facadeUnlock';
import { cleanPlaybackTemp } from '@/services/videoCrypto';
import { isAutoClearPlayCacheEnabled } from '@/services/playbackWindow';
import { useFacadeStore } from '@/state/facadeStore';
import { useLockStore } from '@/state/lockStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';

/**
 * The disguise: a fake app drawn above the real UI and the lock screen.
 * One shared lock: the facade rides on useLockStore.locked. It lifts when the
 * lock lifts (any unlock path), and the hidden long press only switches the
 * normal lock screen on (revealLock). Back behaves like the fake app would.
 */
export function FacadeGate(): React.JSX.Element | null {
  const active = useFacadeStore((s) => s.active);
  const kind = useFacadeStore((s) => s.kind);
  const revealLock = useFacadeStore((s) => s.revealLock);
  const locked = useLockStore((s) => s.locked);
  const method = useSettingsStore((s) => s.appLockMethod);

  // The lock lifted (real or decoy unlock, any route): the facade goes too.
  useEffect(() => {
    if (!locked && useFacadeStore.getState().active) {
      useFacadeStore.getState().dismiss();
    }
  }, [locked]);

  // Leaving the app brings the fake app back at once (no timeout).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'background') {
        return;
      }
      const s = useSettingsStore.getState();
      const ui = useUiStore.getState();
      const wanted = shouldEngageFacade({
        enabled: useFacadeStore.getState().enabled,
        icon: getAppIcon(),
        lockEnabled: s.appLockEnabled,
        lockMethod: s.appLockMethod,
      });
      if (
        wanted == null ||
        authBusy ||
        isLockSuppressed(ui.systemDialogActive, ui.lockSuppressedUntil, Date.now())
      ) {
        return;
      }
      useUiStore.getState().setHiddenUnlocked(false);
      // 8.3.0 — `auto_clear_play_cache_on_exit` (default ON). OFF keeps the
      // decrypted temps across a short app switch so the video resumes
      // instantly; the lock gate below still wipes them on an explicit lock.
      if (isAutoClearPlayCacheEnabled()) {
        cleanPlaybackTemp(null, true);
      }
      useLockStore.getState().setLocked(true);
      useFacadeStore.getState().engage(wanted);
    });
    return () => sub.remove();
  }, []);

  // Back: the fake apps just close; from the revealed lock it returns to them.
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (useFacadeStore.getState().revealLock) {
        useFacadeStore.getState().setRevealLock(false);
      } else {
        BackHandler.exitApp();
      }
      return true;
    });
    return () => sub.remove();
  }, [active]);

  if (!active || kind == null || revealLock) {
    return null;
  }
  const reveal = (): void => useFacadeStore.getState().setRevealLock(true);
  switch (kind) {
    case 'calculator':
      return <CalculatorFacade onPinCandidate={tryFacadeSecret} onSecret={reveal} />;
    case 'notes':
      return <NotesFacade lockMethod={method} onTrySecret={tryFacadeSecret} onReveal={reveal} />;
    case 'weather':
      return <WeatherFacade
          lockMethod={method}
          onTrySecret={tryFacadeSecret}
          onProbeSecret={facadeSecretMatches}
          onReveal={reveal}
        />;
    default:
      return null;
  }
}
