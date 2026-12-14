import { useCallback, useEffect, useRef, useState } from 'react';
import { cleanPlaybackTemp } from '@/services/videoCrypto';
import {
  biometricOpensDecoy,
  evaluatePasswordUnlock,
  evaluatePatternUnlock,
  evaluatePinUnlock,
} from '@/services/decoyUnlock';
import { warmDecoyDummies } from '@/services/decoyPin';
import { enterDecoySession, leaveDecoySession } from '@/services/decoySession';
import {
  Animated,
  AppState,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { isLockSuppressed, shouldLockOnResume } from '@/domain/lockLogic';
import { pwLockRemainingFromNow } from '@/domain/vaultCrypto';
import { withVerifyTimeout, VerifyTimeoutError } from '@/domain/verifyWatchdog';
import { appendErrorLog } from '@/ui/errorLog';
import { useLockStore } from '@/state/lockStore';
import { useWarmStore } from '@/state/warmStore';
import { facadeCovering, useFacadeStore } from '@/state/facadeStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { authenticateUser, authBusy, isBiometricAvailable } from '@/services/appLock';
import { PepperUnavailableError } from '@/services/appPin';
import { clearDecryptedUriCache } from '@/services/vaultCrypto';
import { Icon } from '@/ui/Icon';
import { hapticError, hapticSelect, hapticSuccess } from '@/ui/haptics';
import { strings } from '@/ui/strings.ar';
import { useAccent, accentInk } from '@/ui/useAccent';
import { useKeyboardHeight } from '@/ui/useKeyboardHeight';
import {
  absoluteFill,
  brandViolet,
  colors,
  fonts,
  fontSizes,
  radius,
  spacing,
  withAlpha,
} from '@/ui/theme';
// Deep-audit P2-6 — the error states below use the semantic colors.danger
// (replacing the scattered #FF3B5C / #FF6B7F literals this file carried).
import { PatternGrid } from './PatternGrid';
import { PinKeypad } from './PinKeypad';

/**
 * v6.9 — the METHOD-MODEL lock gate (full redesign).
 *
 * The gate renders ONE screen per the stored method — pin / password /
 * pattern / biometric — and NOTHING else (the settings UI can only pick
 * those four; domain/lockMethods guards the stored rows).
 *
 * The biometric is invoked (auto-prompt + button) ONLY when it is a real
 * unlock factor: method = biometric, or the biometricAlso companion. A
 * PIN/password/pattern WITHOUT the companion never triggers the system
 * dialog — the pre-v6.9 bug where «توفرت بصمة → يطلبها تلقائيًا».
 *
 * With the companion, authenticateUser runs disableDeviceFallback: true (the
 * fingerprint itself must open the app, not the device PIN); in biometric-
 * ONLY mode the device fallback stays on so a user whose fingerprints were
 * removed is never locked out.
 *
 * The 5-wrong-tries → 30s cooldown is SHARED by every method (the counters
 * live in settingsStore as appLockFails/appLockLockUntil).
 *
 * AppState: on background store the timestamp + relock the hidden-folder
 * session; on active re-lock per the timeout policy (ignoring events while
 * a system auth prompt or a system dialog is on screen — isLockSuppressed).
 * Hardware back is swallowed while locked.
 */
export function AppLockGate(): React.JSX.Element | null {
  const locked = useLockStore((s) => s.locked);
  // A fake app is covering the real UI: the lock screen stays silent under it
  // (no biometric prompt, no back swallowing) until the hidden reveal.
  const facadeCovers = useFacadeStore((s) => s.active && !s.revealLock);
  const appLockEnabled = useSettingsStore((s) => s.appLockEnabled);
  const method = useSettingsStore((s) => s.appLockMethod);
  const biometricAlso = useSettingsStore((s) => s.appLockBiometricAlso);
  const backgroundedAtRef = useRef<number | null>(null);
  const promptingRef = useRef(false);

  // The biometric is a real factor only in these two shapes.
  const useBiometric = method === 'biometric' || (method != null && biometricAlso);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        backgroundedAtRef.current = Date.now();
        // H-11 (تقرير المرحلة 6) — the hidden-folder session relocks on a
        // REAL background stint (the app lock being disabled or long-timeout
        // must not leave the hidden folder open after the user leaves the
        // app). The isLockSuppressed guard keeps the Android 13+ system
        // dialogs (delete confirms, share sheets) from kicking the user out
        // mid-flow: those background the app for a moment too, and the grace
        // window after them covers the return.
        const ui = useUiStore.getState();
        if (!isLockSuppressed(ui.systemDialogActive, ui.lockSuppressedUntil, Date.now())) {
          useUiStore.getState().setHiddenUnlocked(false);
        }
      } else if (state === 'active') {
        const s = useSettingsStore.getState();
        const ui = useUiStore.getState();
        if (
          s.appLockEnabled &&
          s.appLockMethod != null &&
          !authBusy &&
          !isLockSuppressed(ui.systemDialogActive, ui.lockSuppressedUntil, Date.now()) &&
          shouldLockOnResume(backgroundedAtRef.current, Date.now(), s.lockTimeoutSec)
        ) {
          useLockStore.getState().setLocked(true);
          cleanPlaybackTemp(null, true);
        }
      }
    });
    return () => sub.remove();
  }, []);

  const runPrompt = useCallback(() => {
    // Never prompt over a fake app: the fingerprint is offered only after
    // the facade's secret entry has revealed the real lock screen.
    if (promptingRef.current || facadeCovering()) {
      return;
    }
    promptingRef.current = true;
    void (async () => {
      // v6.9 — the companion must prove the FINGERPRINT (device fallback
      // off); biometric-only keeps the fallback as the anti-lockout hatch.
      const ok = await authenticateUser(strings.lockPrompt, strings.cancel, {
        disableDeviceFallback: method !== 'biometric',
      });
      promptingRef.current = false;
      if (ok) {
        // Prompt 5: with a decoy set for this lock method the fingerprint
        // opens the DECOY session (the real one needs the real secret).
        // Awaited BEFORE the lock screen goes away, so no frame shows the
        // wrong library. A failure falls back to the DECOY-safe side: stay
        // locked rather than risk showing real rows.
        try {
          if (await biometricOpensDecoy(method)) {
            await enterDecoySession();
          } else {
            await leaveDecoySession();
          }
          useLockStore.getState().setLocked(false);
        } catch (err) {
          appendErrorLog({ message: `[appLock] biometric session switch failed: ${String(err)}` });
        }
      }
    })();
  }, [method]);

  // Auto-prompt when the lock engages — ONLY for the shapes where the
  // biometric actually unlocks (checked async once per lock).
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  useEffect(() => {
    if (!locked || !useBiometric) {
      return undefined;
    }
    let alive = true;
    void isBiometricAvailable().then((available) => {
      if (alive) {
        setBiometricAvailable(available);
      }
    });
    return () => {
      alive = false;
    };
  }, [locked, useBiometric]);

  useEffect(() => {
    if (locked && !facadeCovers && appLockEnabled && useBiometric && biometricAvailable) {
      runPrompt();
    }
  }, [locked, facadeCovers, appLockEnabled, useBiometric, biometricAvailable, runPrompt]);

  // Block the hardware back button while locked.
  useEffect(() => {
    if (!locked || facadeCovers) {
      return undefined;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [locked, facadeCovers]);

  // Prompt 5: build the throwaway rows that keep unlock timing equal.
  useEffect(() => {
    if (locked) {
      void warmDecoyDummies().catch(() => undefined);
    }
  }, [locked]);

  // v5.7 — engaging the lock wipes the decrypted-uri LRU: plaintext vault
  // photos must not outlive the lock overlay in memory.
  useEffect(() => {
    if (locked) {
      clearDecryptedUriCache();
    }
  }, [locked]);

  if (!locked || !appLockEnabled || facadeCovers) {
    return null;
  }

  const onUnlocked = () => {
    // password / pattern / PIN success = the REAL session. The library is
    // restored BEFORE the lock screen goes away.
    void leaveDecoySession().finally(() => useLockStore.getState().setLocked(false));
  };
  // Decoy PIN: the library is already rebuilt without private rows (awaited
  // by the PIN screen) before the lock screen goes away.
  const onDecoyUnlocked = () => useLockStore.getState().setLocked(false);
  const showBiometricButton = useBiometric && biometricAvailable;

  switch (method) {
    case 'pin':
      return (
        <AppLockPinScreen
          biometricAvailable={showBiometricButton}
          onBiometric={runPrompt}
          onUnlocked={onUnlocked}
          onDecoyUnlocked={onDecoyUnlocked}
        />
      );
    case 'password':
      return (
        <AppLockPasswordScreen
          biometricAvailable={showBiometricButton}
          onBiometric={runPrompt}
          onUnlocked={onUnlocked}
          onDecoyUnlocked={onDecoyUnlocked}
        />
      );
    case 'pattern':
      return (
        <AppLockPatternScreen
          biometricAvailable={showBiometricButton}
          onBiometric={runPrompt}
          onUnlocked={onUnlocked}
          onDecoyUnlocked={onDecoyUnlocked}
        />
      );
    case 'biometric':
      return (
        <AppLockBiometricScreen biometricAvailable={biometricAvailable} onBiometric={runPrompt} />
      );
    default:
      // No valid method (corrupt row / disabled): never render a lock the
      // user cannot answer.
      return null;
  }
}

/** The v6.9 method-agnostic countdown: seeds + ticks the shared cooldown. */
function useLockoutCountdown(): [number, (ms: number) => void] {
  const [remaining, setRemaining] = useState(() =>
    pwLockRemainingFromNow(useSettingsStore.getState().appLockLockUntil),
  );
  const active = remaining > 0;
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const timer = setInterval(() => {
      setRemaining(pwLockRemainingFromNow(useSettingsStore.getState().appLockLockUntil));
    }, 500);
    return () => clearInterval(timer);
  }, [active]); // re-arm only on the locked/unlocked edge
  return [remaining, setRemaining];
}

/**
 * 8.2.0 — «جارٍ تجهيز أول فيديو…» while the warm decrypt runs behind the lock
 * screen. Without it the preparation was completely invisible: he could not
 * tell whether it happened at all. Silent the moment the copy is ready.
 */
function WarmHint(): React.JSX.Element | null {
  const phase = useWarmStore((s) => s.phase);
  if (phase !== 'decrypting') {
    return null;
  }
  return (
    <Text style={styles.warmHint} numberOfLines={1}>
      {strings.preparingFirstVideo}
    </Text>
  );
}

/** Records a wrong attempt; hands back the fresh cooldown. */
function registerFailure(): number {
  const next = useSettingsStore.getState().registerAppLockFailure();
  // 8.2.0 — a few wrong tries and the pre-unlock plaintext is wiped: the warm
  // copy exists for the person who knows the secret, nobody else. The FORCED
  // clean does both halves through the existing wipe listeners (the temp file
  // goes, and playbackWindow drops the warm entry with it), so the lock screen
  // needs no new import and no new dependency on the window.
  if (useSettingsStore.getState().appLockFails >= 3) {
    cleanPlaybackTemp(null, true);
  }
  return next.lockedUntil > 0 ? pwLockRemainingFromNow(next.lockedUntil) : 0;
}

/** The shared biometric button (companion or biometric-only mode). */
function BiometricButton({ onPress }: { onPress: () => void }): React.JSX.Element {
  const accent = useAccent();
  return (
    <Pressable
      style={[styles.button, { backgroundColor: withAlpha(accent, 0.18), borderColor: accent }]}
      onPress={onPress}
      accessibilityLabel={strings.unlockWithFingerprint}
    >
      <Icon name="finger-print" size={22} color={accent} />
      <Text style={[styles.buttonText, { color: accentInk(accent) }]}>
        {strings.unlockWithFingerprint}
      </Text>
    </Pressable>
  );
}

/** The brand mark: a navy square with an R and a lime lock shackle. */
function LockLogo(): React.JSX.Element {
  return (
    <View style={styles.logo} accessibilityRole="image">
      <View style={styles.logoShackle} />
      <Text style={styles.logoLetter}>R</Text>
    </View>
  );
}

/** The shared header: logo + titles. */
function LockHeader({ message }: { message: string }): React.JSX.Element {
  return (
    <>
      <LockLogo />
      <Text style={styles.title}>{strings.appName}</Text>
      <WarmHint />
      <Text style={styles.message}>{message}</Text>
    </>
  );
}

/* ── PIN (the v6.1 keypad, carried into the method model) ──────────────── */

function AppLockPinScreen({
  biometricAvailable,
  onBiometric,
  onUnlocked,
  onDecoyUnlocked,
}: {
  biometricAvailable: boolean;
  onBiometric: () => void;
  onUnlocked: () => void;
  onDecoyUnlocked: () => void;
}): React.JSX.Element {
  const accent = useAccent();
  const [digits, setDigits] = useState('');
  const [phase, setPhase] = useState<'idle' | 'verifying' | 'error'>('idle');
  const [unreadable, setUnreadable] = useState(false);
  const [lockRemainingMs, setLockRemainingMs] = useLockoutCountdown();
  const [busySeconds, setBusySeconds] = useState(0);
  const locked = lockRemainingMs > 0;
  const busy = phase === 'verifying';
  // v6.9 — the Animated values live in lazy useState slots (one instance,
  // no render-phase ref access).
  const [shake] = useState(() => new Animated.Value(0));
  const [dotPop] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (!busy) {
      return undefined;
    }
    const t0 = Date.now();
    const reset = setTimeout(() => setBusySeconds(0), 0);
    const timer = setInterval(() => {
      setBusySeconds(Math.floor((Date.now() - t0) / 1000));
    }, 1000);
    return () => {
      clearTimeout(reset);
      clearInterval(timer);
    };
  }, [busy]);

  const showError = () => {
    setPhase('error');
    hapticError();
    shake.setValue(0);
    Animated.sequence([
      Animated.timing(shake, { toValue: 10, duration: 55, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -10, duration: 55, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 6, duration: 55, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 55, useNativeDriver: true }),
    ]).start();
    setTimeout(() => {
      setPhase('idle');
      setUnreadable(false);
      setDigits('');
    }, 650);
  };

  const submit = async (pin: string) => {
    if (busy || phase === 'error') {
      return;
    }
    setPhase('verifying');
    try {
      // Prompt 5: the REAL PIN is checked first; the decoy PIN is only tried
      // when it fails, and a wrong PIN counts toward the SAME lockout.
      const decision = await evaluatePinUnlock(
        pin,
        useSettingsStore.getState().verifyAppLockPin,
        withVerifyTimeout,
      );
      if (decision === 'real') {
        useSettingsStore.getState().resetAppLockFailures();
        hapticSuccess();
        onUnlocked();
        return;
      }
      if (decision === 'decoy') {
        useSettingsStore.getState().resetAppLockFailures();
        hapticSuccess();
        await enterDecoySession();
        onDecoyUnlocked();
        return;
      }
      const cooldown = registerFailure();
      if (cooldown > 0) {
        setLockRemainingMs(cooldown);
      }
      showError();
    } catch (error) {
      if (error instanceof VerifyTimeoutError) {
        appendErrorLog({ message: '[appLock] PIN verify watchdog fired (12s) — UI recovered' });
      }
      if (error instanceof PepperUnavailableError) {
        setUnreadable(true);
      }
      showError();
    }
  };

  const pressDigit = (d: string) => {
    if (locked || busy || phase === 'error') {
      return;
    }
    hapticSelect();
    const next = (digits + d).slice(0, 4);
    setDigits(next);
    dotPop.setValue(0.55);
    Animated.spring(dotPop, {
      toValue: 1,
      friction: 4,
      tension: 200,
      useNativeDriver: true,
    }).start();
    if (next.length === 4) {
      setTimeout(() => void submit(next), 90);
    }
  };

  const deleteDigit = () => {
    if (locked || busy || phase === 'error' || digits.length === 0) {
      return;
    }
    hapticSelect();
    setDigits(digits.slice(0, -1));
  };

  const canConfirm = digits.length === 4 && !locked && !busy && phase !== 'error';
  const dotFill = (i: number): string | undefined => {
    if (phase === 'error') {
      return colors.danger;
    }
    return i < digits.length ? accent : undefined;
  };

  return (
    <View style={styles.overlay}>
      <LockHeader message={strings.appPinEnter} />
      <Animated.View
        style={[styles.dotsRow, { transform: [{ translateX: shake }, { scale: dotPop }] }]}
      >
        {[0, 1, 2, 3].map((i) => {
          const fill = dotFill(i);
          return (
            <Animated.View
              key={i}
              style={[
                styles.dot,
                fill != null ? { backgroundColor: fill, borderColor: fill } : null,
                busy && i < digits.length ? { opacity: 0.55 } : null,
              ]}
            />
          );
        })}
      </Animated.View>
      {phase === 'error' ? (
        <Text style={styles.errorText}>
          ‏{unreadable ? strings.keystoreUnreadable : strings.appPinWrong}
        </Text>
      ) : locked ? (
        <Text style={styles.errorText}>
          {strings.pwLockoutShort.replace('%1', String(Math.ceil(lockRemainingMs / 1000)))}
        </Text>
      ) : (
        <Text style={styles.hintText}>
          {busy
            ? strings.appPinCheckingSecs.replace('%1', String(busySeconds))
            : strings.appPinHint}
        </Text>
      )}
      <PinKeypad
        disabled={locked || busy}
        canConfirm={canConfirm}
        deleteDisabled={digits.length === 0}
        onDigit={pressDigit}
        onDelete={deleteDigit}
        onConfirm={() => void submit(digits)}
      />
      {biometricAvailable ? <BiometricButton onPress={onBiometric} /> : null}
    </View>
  );
}

/* ── PASSWORD (v6.9: system keyboard, shared cooldown) ──────────────────── */

function AppLockPasswordScreen({
  biometricAvailable,
  onBiometric,
  onUnlocked,
  onDecoyUnlocked,
}: {
  biometricAvailable: boolean;
  onBiometric: () => void;
  onUnlocked: () => void;
  onDecoyUnlocked: () => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  // The device key store did not answer: a different, kind message, never counted.
  const [unreadable, setUnreadable] = useState(false);
  const [lockRemainingMs, setLockRemainingMs] = useLockoutCountdown();
  const locked = lockRemainingMs > 0;
  const [shake] = useState(() => new Animated.Value(0));

  const showError = () => {
    setError(true);
    hapticError();
    shake.setValue(0);
    Animated.sequence([
      Animated.timing(shake, { toValue: 10, duration: 55, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -10, duration: 55, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 6, duration: 55, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 55, useNativeDriver: true }),
    ]).start();
    setTimeout(() => {
      setError(false);
      setUnreadable(false);
      setDraft('');
    }, 650);
  };

  const submit = async () => {
    if (busy || locked || error || draft.length === 0) {
      return;
    }
    setBusy(true);
    try {
      const decision = await evaluatePasswordUnlock(
        draft,
        useSettingsStore.getState().verifyAppLockPassword,
        withVerifyTimeout,
      );
      if (decision === 'real') {
        useSettingsStore.getState().resetAppLockFailures();
        hapticSuccess();
        onUnlocked();
        return;
      }
      if (decision === 'decoy') {
        useSettingsStore.getState().resetAppLockFailures();
        hapticSuccess();
        await enterDecoySession();
        onDecoyUnlocked();
        return;
      }
      const cooldown = registerFailure();
      if (cooldown > 0) {
        setLockRemainingMs(cooldown);
      }
      showError();
    } catch (err) {
      if (err instanceof VerifyTimeoutError) {
        appendErrorLog({ message: '[appLock] password verify watchdog fired (12s)' });
      }
      if (err instanceof PepperUnavailableError) {
        setUnreadable(true);
      }
      showError();
    } finally {
      setBusy(false);
    }
  };

  const canSubmit = draft.length > 0 && !busy && !locked && !error;

  // v7.0.6 — the main window does not resize for the keyboard under
  // edge-to-edge either: pad the centered content by the keyboard extent so
  // the column centers in the area ABOVE the keyboard — the field can never
  // end up behind it on short screens / large system fonts, and the scroll
  // stays as the safety net for extreme cases.
  const keyboard = useKeyboardHeight();

  return (
    // Deep-audit P2-2 — the system keyboard can shrink the viewport below
    // the gate's natural height on small screens / large system fonts: the
    // old fixed centered overlay CLIPPED the input and the unlock button
    // with no way to reach them. A scrollable, centered container keeps
    // everything reachable (keyboardShouldPersistTaps so the button works
    // while the keyboard is up). Same look when there IS room.
    <ScrollView
      style={styles.overlayScroll}
      contentContainerStyle={[styles.overlayContent, keyboard > 0 && { paddingBottom: keyboard }]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <LockHeader message={strings.lockPasswordEnter} />
      <Animated.View style={{ transform: [{ translateX: shake }], alignSelf: 'stretch' }}>
        <TextInput
          style={[styles.passwordInput, error && styles.passwordInputError]}
          value={draft}
          onChangeText={setDraft}
          placeholder={strings.lockPasswordEnter}
          placeholderTextColor={colors.textSecondary}
          secureTextEntry
          autoCorrect={false}
          autoFocus
          editable={!busy && !locked}
          textAlign="right"
          onSubmitEditing={() => void submit()}
          returnKeyType="done"
          accessibilityLabel={strings.lockPasswordEnter}
        />
      </Animated.View>
      {error ? (
        <Text style={styles.errorText}>
          ‏{unreadable ? strings.keystoreUnreadable : strings.lockPasswordWrong}
        </Text>
      ) : locked ? (
        <Text style={styles.errorText}>
          {strings.pwLockoutShort.replace('%1', String(Math.ceil(lockRemainingMs / 1000)))}
        </Text>
      ) : (
        <Text style={styles.hintText}>{busy ? strings.appPinChecking : ''}</Text>
      )}
      <Pressable
        style={[styles.submit, !canSubmit && styles.submitDisabled]}
        disabled={!canSubmit}
        onPress={() => void submit()}
        accessibilityRole="button"
        accessibilityLabel={strings.lockPasswordUnlock}
      >
        <Text style={styles.submitText}>{strings.lockPasswordUnlock}</Text>
      </Pressable>
      {biometricAvailable ? <BiometricButton onPress={onBiometric} /> : null}
    </ScrollView>
  );
}

/* ── PATTERN (v6.9: the 3×3 grid, shared cooldown) ─────────────────────── */

function AppLockPatternScreen({
  biometricAvailable,
  onBiometric,
  onUnlocked,
  onDecoyUnlocked,
}: {
  biometricAvailable: boolean;
  onBiometric: () => void;
  onUnlocked: () => void;
  onDecoyUnlocked: () => void;
}): React.JSX.Element {
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  // 8.1.2 — L17: the device key store did not answer is a different, honest
  // message (never counted as a wrong pattern), as the password screen
  // already says at its own error line.
  const [unreadable, setUnreadable] = useState(false);
  const [lockRemainingMs, setLockRemainingMs] = useLockoutCountdown();
  const locked = lockRemainingMs > 0;
  const [shake] = useState(() => new Animated.Value(0));

  const showError = () => {
    setError(true);
    hapticError();
    shake.setValue(0);
    Animated.sequence([
      Animated.timing(shake, { toValue: 10, duration: 55, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -10, duration: 55, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 6, duration: 55, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 55, useNativeDriver: true }),
    ]).start();
    setTimeout(() => {
      setError(false);
      setUnreadable(false);
      setAttempt((n) => n + 1); // fresh grid for the retry
    }, 650);
  };

  const submit = async (dots: number[]) => {
    if (busy || locked) {
      return;
    }
    setBusy(true);
    try {
      const decision = await evaluatePatternUnlock(
        dots,
        useSettingsStore.getState().verifyAppLockPattern,
        withVerifyTimeout,
      );
      if (decision === 'real') {
        useSettingsStore.getState().resetAppLockFailures();
        hapticSuccess();
        onUnlocked();
        return;
      }
      if (decision === 'decoy') {
        useSettingsStore.getState().resetAppLockFailures();
        hapticSuccess();
        await enterDecoySession();
        onDecoyUnlocked();
        return;
      }
      const cooldown = registerFailure();
      if (cooldown > 0) {
        setLockRemainingMs(cooldown);
      }
      showError();
    } catch (err) {
      if (err instanceof VerifyTimeoutError) {
        appendErrorLog({ message: '[appLock] pattern verify watchdog fired (12s)' });
      }
      if (err instanceof PepperUnavailableError) {
        setUnreadable(true);
      }
      showError();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.overlay}>
      <LockHeader message={strings.lockPatternEnter} />
      <Animated.View style={{ transform: [{ translateX: shake }] }}>
        <PatternGrid
          key={attempt}
          onPatternComplete={(dots) => void submit(dots)}
          error={error}
          disabled={busy || locked}
        />
      </Animated.View>
      {error ? (
        <Text style={styles.errorText}>
          ‏{unreadable ? strings.keystoreUnreadable : strings.lockPatternWrong}
        </Text>
      ) : locked ? (
        <Text style={styles.errorText}>
          {strings.pwLockoutShort.replace('%1', String(Math.ceil(lockRemainingMs / 1000)))}
        </Text>
      ) : (
        <Text style={styles.hintText}>
          {busy ? strings.appPinChecking : strings.lockPatternEnter}
        </Text>
      )}
      {biometricAvailable ? <BiometricButton onPress={onBiometric} /> : null}
    </View>
  );
}

/* ── BIOMETRIC-ONLY (the pre-v6.9 shape, kept as its own method) ───────── */

function AppLockBiometricScreen({
  biometricAvailable,
  onBiometric,
}: {
  biometricAvailable: boolean;
  onBiometric: () => void;
}): React.JSX.Element {
  const accent = useAccent();
  return (
    <View style={styles.overlay}>
      <Icon name="lock-closed" size={56} color={accent} />
      <Text style={styles.title}>{strings.appName}</Text>
      <WarmHint />
      <Text style={styles.message}>{strings.lockedTitle}</Text>
      {biometricAvailable ? (
        /* The prompt itself carries the device-credential fallback (the
           anti-lockout hatch when the enrolled fingerprints were removed). */
        <BiometricButton onPress={onBiometric} />
      ) : (
        /* L-05 — the fingerprints/screen-lock were REMOVED from the device:
           say so instead of failing silently (the old screen rendered the
           button no matter what, and it just did nothing). The retry re-runs
           the system prompt (a re-enrolled fingerprint works immediately). */
        <>
          <Text style={styles.hintText}>{strings.lockNotAvailable}</Text>
          <BiometricButton onPress={onBiometric} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...absoluteFill,
    backgroundColor: colors.background,
    zIndex: 1000,
    elevation: 1000,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    paddingHorizontal: spacing.xl,
  },
  /** Deep-audit P2-2 — the PASSWORD screen's keyboard-proof shell: same
   *  full-screen dark overlay, but SCROLLABLE so a raised keyboard can
   *  never clip the input / unlock button out of reach. */
  overlayScroll: {
    ...absoluteFill,
    backgroundColor: colors.background,
    zIndex: 1000,
    elevation: 1000,
  },
  overlayContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xl,
  },
  logo: {
    width: 76,
    height: 76,
    borderRadius: 22,
    backgroundColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xl,
  },
  logoShackle: {
    position: 'absolute',
    top: -14,
    width: 30,
    height: 26,
    borderWidth: 5,
    borderBottomWidth: 0,
    borderTopLeftRadius: 15,
    borderTopRightRadius: 15,
    borderColor: colors.accent,
    zIndex: -1,
  },
  logoLetter: {
    color: colors.onInk,
    fontFamily: fonts.bold,
    fontSize: 40,
    includeFontPadding: false,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
    marginTop: -spacing.xs,
    includeFontPadding: false,
  },
  /** 8.2.0 — the warm-up line: quiet, never a second title. */
  warmHint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    marginTop: spacing.xs,
    textAlign: 'center',
  },
  message: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    includeFontPadding: false,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.xl,
    minHeight: 48,
    justifyContent: 'center',
    marginTop: spacing.lg,
  },
  buttonText: {
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
    includeFontPadding: false,
  },
  // ── PIN screen — glass keys ──
  dotsRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.sm,
    minHeight: 18,
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.textSecondary,
  },
  errorText: {
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    minHeight: 20,
    color: colors.danger, // P2-6 — the semantic danger red
    includeFontPadding: false,
  },
  hintText: {
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    minHeight: 20,
    color: colors.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  // ── password screen ──
  passwordInput: {
    alignSelf: 'stretch',
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    minHeight: 48,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  passwordInputError: {
    borderColor: colors.danger,
  },
  submit: {
    minHeight: 48,
    borderRadius: radius.pill,
    backgroundColor: brandViolet,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
  submitDisabled: {
    opacity: 0.45,
  },
  submitText: {
    color: colors.onInk,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
    includeFontPadding: false,
  },
});
