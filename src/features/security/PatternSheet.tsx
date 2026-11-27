import { useCallback, useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { PatternGrid } from './PatternGrid';
import type { SecretSheetResult } from './PasswordSheet';
import { authenticateUser } from '@/services/appLock';
import { useSettingsStore } from '@/state/settingsStore';
import { pwLockRemainingFromNow } from '@/domain/vaultCrypto';
import { withVerifyTimeout, VerifyTimeoutError } from '@/domain/verifyWatchdog';
import { appendErrorLog } from '@/ui/errorLog';
import { hapticError, hapticSuccess } from '@/ui/haptics';
import { saveOwnDecoySecret, verifyOwnDecoySecret } from '@/services/decoySelf';
import { setDecoySecret, verifyDecoySecret } from '@/services/decoyPin';
import { encodePattern } from '@/domain/lockMethods';
import { strings } from '@/ui/strings.ar';
import { useAccent, withAlpha, accentInk } from '@/ui/useAccent';
import { colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';

export type PatternSheetMode = 'verify' | 'set' | 'change';

type PatternSheetProps = {
  visible: boolean;
  mode: PatternSheetMode;
  onClose: () => void;
  onDone: (result: SecretSheetResult) => void;
  /** Offer the «إضافة البصمة أيضًا؟» step after a successful set/change. */
  offerBiometric?: boolean;
  /** Prompt 5: 'decoy' saves the DECOY pattern instead of the lock's. */
  target?: 'real' | 'decoy' | 'decoy-self';
};

/**
 * v6.9 — the app-lock PATTERN flows in settings (a primary lock method now).
 *
 * - set:    draw (>= 4 dots) → re-draw to confirm → (optional biometric
 *           step) → saved.
 * - change: draw the old one → new + confirm.
 * - verify: just prove knowledge (disable / switch / weaken companion).
 *
 * The grid remounts (`key={attempt}`) between drawings — each attempt
 * starts from a clean pattern. WRONG attempts feed the SHARED 5-tries → 30s
 * counter. The «نسيت السر؟» escape runs the biometric and is rendered only
 * when the biometric companion is on (the one recovery path); without it
 * the set step shows the reinstall warning instead.
 */
export function PatternSheet({
  visible,
  mode,
  onClose,
  onDone,
  offerBiometric = false,
  target = 'real',
}: PatternSheetProps): React.JSX.Element {
  const accent = useAccent();
  const appLockBiometricAlso = useSettingsStore((s) => s.appLockBiometricAlso);
  const [step, setStep] = useState<'entry' | 'new' | 'confirm' | 'biometric'>(
    mode === 'set' ? 'new' : 'entry',
  );
  const [attempt, setAttempt] = useState(0);
  const [newPattern, setNewPattern] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [lockRemainingMs, setLockRemainingMs] = useState(() =>
    pwLockRemainingFromNow(useSettingsStore.getState().appLockLockUntil),
  );
  const locked = lockRemainingMs > 0;
  const [shake] = useState(() => new Animated.Value(0));

  // L-04 — live countdown while the shared lockout is engaged (the text
  // used to freeze at «30 ثانية» forever; same fix as PasswordSheet —
  // PinPadSheet/AppLockGate always had this ticker).
  useEffect(() => {
    if (!locked) {
      return undefined;
    }
    const timer = setInterval(() => {
      setLockRemainingMs(pwLockRemainingFromNow(useSettingsStore.getState().appLockLockUntil));
    }, 500);
    return () => clearInterval(timer);
  }, [locked]);

  // Deep-audit P0-2 — a reopen must start the flow FROM SCRATCH (same fix
  // as PasswordSheet): the component outlives its hidden sheet, so the
  // `step`/`newPattern` state used to resume at a stale «confirm» drawing.
  // `attempt` also resets so the grid remounts clean.
  useEffect(() => {
    if (!visible) {
      return;
    }
    setStep(mode === 'set' ? 'new' : 'entry');
    setAttempt(0);
    setNewPattern([]);
    setBusy(false);
    setError(false);
    setMessage(null);
    setLockRemainingMs(pwLockRemainingFromNow(useSettingsStore.getState().appLockLockUntil));
  }, [visible, mode]);

  const showError = useCallback(
    (text: string) => {
      setError(true);
      setMessage(text);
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
        setMessage(null);
        setAttempt((n) => n + 1); // fresh grid for the retry
      }, 650);
    },
    [shake],
  );

  const titleFor = (): string => {
    if (step === 'entry') {
      return mode === 'change' ? strings.lockChangeSecret : strings.lockPatternEnter;
    }
    if (step === 'new') {
      return strings.lockPatternSetNew;
    }
    if (step === 'confirm') {
      return strings.lockPatternConfirmNew;
    }
    return strings.lockOfferBiometric;
  };

  const handleEntry = async (dots: number[]) => {
    if (busy || locked) {
      return;
    }
    setBusy(true);
    try {
      if (target === 'decoy-self') {
        if (!(await withVerifyTimeout(verifyOwnDecoySecret('pattern', encodePattern(dots))))) {
          showError(strings.lockPatternWrong);
          return;
        }
      } else {
        const ok = await withVerifyTimeout(useSettingsStore.getState().verifyAppLockPattern(dots));
        if (!ok) {
          const next = useSettingsStore.getState().registerAppLockFailure();
          if (next.lockedUntil > 0) {
            setLockRemainingMs(pwLockRemainingFromNow(next.lockedUntil));
          }
          showError(strings.lockPatternWrong);
          return;
        }
        useSettingsStore.getState().resetAppLockFailures();
      }
      if (mode === 'verify') {
        onDone({ ok: true });
        return;
      }
      // change → draw the new one now.
      setStep('new');
      setAttempt((n) => n + 1);
    } catch (err) {
      if (err instanceof VerifyTimeoutError) {
        appendErrorLog({ message: '[appLock] pattern verify watchdog fired (12s)' });
        showError(strings.appPinSlow);
      } else {
        showError(strings.appPinError);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleNew = (dots: number[]) => {
    setNewPattern(dots);
    setStep('confirm');
    setAttempt((n) => n + 1);
  };

  const handleConfirm = async (dots: number[]) => {
    if (busy) {
      return;
    }
    if (dots.join('-') !== newPattern.join('-')) {
      showError(strings.passwordsDontMatch);
      setStep('new');
      return;
    }
    setBusy(true);
    try {
      if (target === 'decoy-self') {
        const res = await withVerifyTimeout(
          saveOwnDecoySecret('pattern', encodePattern(newPattern)),
        );
        if (res === 'ok') {
          hapticSuccess();
          onDone({ ok: true, biometricAlso: false });
          return;
        }
        showError(strings.lockPatternTooShort);
        setStep('new');
        return;
      }
      if (target === 'decoy') {
        const settings = useSettingsStore.getState();
        const res = await withVerifyTimeout(
          setDecoySecret('pattern', encodePattern(newPattern), {
            lockMethod: settings.appLockMethod,
            verifyReal: () => settings.verifyAppLockPattern(newPattern),
          }),
        );
        if (res === 'ok') {
          hapticSuccess();
          onDone({ ok: true, biometricAlso: false });
          return;
        }
        showError(res === 'same-as-real' ? strings.decoySameAsReal : strings.lockPatternTooShort);
        setStep('new');
        return;
      }
      // Prompt 5: the REAL pattern may never equal the decoy pattern.
      if (await withVerifyTimeout(verifyDecoySecret('pattern', encodePattern(newPattern)))) {
        showError(strings.realSameAsDecoy);
        setStep('new');
        return;
      }
      const ok = await withVerifyTimeout(useSettingsStore.getState().setAppLockPattern(newPattern));
      if (!ok) {
        showError(strings.lockPatternTooShort);
        setStep('new');
        return;
      }
      hapticSuccess();
      if (offerBiometric) {
        setStep('biometric');
        setAttempt((n) => n + 1);
        return;
      }
      onDone({ ok: true, biometricAlso: false });
    } catch (err) {
      if (err instanceof VerifyTimeoutError) {
        appendErrorLog({ message: '[appLock] pattern set watchdog fired (12s)' });
        showError(strings.appPinSlow);
      } else {
        showError(strings.appPinError);
      }
    } finally {
      setBusy(false);
    }
  };

  const addBiometric = async () => {
    if (busy) {
      return;
    }
    setBusy(true);
    const ok = await authenticateUser(strings.lockBiometricVerifyPrompt, strings.cancel, {
      disableDeviceFallback: true,
    });
    setBusy(false);
    onDone({ ok: true, biometricAlso: ok });
  };

  const forgot = async () => {
    if (busy) {
      return;
    }
    const ok = await authenticateUser(strings.lockPrompt, strings.cancel, {
      disableDeviceFallback: true,
    });
    if (!ok) {
      return;
    }
    if (mode === 'verify') {
      onDone({ ok: true });
    } else {
      setStep('new');
      setAttempt((n) => n + 1);
    }
  };

  return (
    // v7.0.7 — no `gestures` root anymore: PatternGrid draws through the
    // CLASSIC responder system (since v7.0.1), which needs no
    // GestureHandlerRootView inside the sheet's Dialog window. The extra
    // root was introduced for the old RNGH Pan grid and only added a
    // coordinate wild card inside the dialog (RNGH-in-Dialog was the prime
    // suspect of the v6.9 offset reports).
    <Sheet visible={visible} onClose={onClose}>
      <View style={styles.wrap}>
        <SheetHandle />
        <Text style={styles.title}>{titleFor()}</Text>

        {step === 'biometric' ? (
          <View style={styles.bioStep}>
            <Text style={styles.bioHint}>{strings.lockOfferBiometric}</Text>
            <Pressable
              style={[
                styles.bioButton,
                { borderColor: accent, backgroundColor: withAlpha(accent, 0.18) },
              ]}
              onPress={() => void addBiometric()}
              accessibilityRole="button"
              accessibilityLabel={strings.lockOfferBiometricYes}
            >
              <Text style={[styles.bioButtonText, { color: accentInk(accent) }]}>
                {strings.lockOfferBiometricYes}
              </Text>
            </Pressable>
            <Pressable
              style={styles.bioButtonGhost}
              onPress={() => onDone({ ok: true, biometricAlso: false })}
              accessibilityRole="button"
              accessibilityLabel={strings.lockOfferBiometricNo}
            >
              <Text style={styles.bioButtonTextSecondary}>{strings.lockOfferBiometricNo}</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <Animated.View style={{ transform: [{ translateX: shake }] }}>
              <PatternGrid
                key={attempt}
                onPatternComplete={(dots) => {
                  if (step === 'entry') {
                    return void handleEntry(dots);
                  }
                  if (step === 'new') {
                    return handleNew(dots);
                  }
                  return void handleConfirm(dots);
                }}
                error={error}
                disabled={busy || locked}
              />
            </Animated.View>

            {error ? (
              <Text style={styles.statusText}>‏{message ?? strings.lockPatternWrong}</Text>
            ) : locked ? (
              <Text style={styles.statusText}>
                {strings.pwLockoutShort.replace('%1', String(Math.ceil(lockRemainingMs / 1000)))}
              </Text>
            ) : (
              <Text style={styles.hint}>
                {busy
                  ? strings.appPinChecking
                  : step === 'new' && !appLockBiometricAlso
                    ? strings.lockForgetWarning
                    : strings.lockPatternTryAgain}
              </Text>
            )}

            {step === 'entry' && appLockBiometricAlso ? (
              <Pressable style={styles.forgot} onPress={() => void forgot()} disabled={busy}>
                <Text style={styles.forgotText}>{strings.lockForgotSecret}</Text>
                <Text style={styles.forgotHint}>{strings.lockForgotBiometricHint}</Text>
              </Pressable>
            ) : null}
          </>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    alignItems: 'stretch',
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.md,
    includeFontPadding: false,
  },
  statusText: {
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    minHeight: 20,
    color: colors.danger,
    textAlign: 'center',
    marginTop: spacing.sm,
    includeFontPadding: false,
  },
  hint: {
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    minHeight: 20,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.sm,
    includeFontPadding: false,
  },
  bioStep: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingBottom: spacing.md,
  },
  bioHint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    textAlign: 'center',
    includeFontPadding: false,
  },
  bioButton: {
    minHeight: 48,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
  bioButtonText: {
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
    includeFontPadding: false,
  },
  bioButtonGhost: {
    minHeight: 48,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
  bioButtonTextSecondary: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
    includeFontPadding: false,
  },
  forgot: {
    alignItems: 'center',
    paddingVertical: spacing.sm,
    gap: 2,
  },
  forgotText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    includeFontPadding: false,
  },
  forgotHint: {
    color: colors.textTertiary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    includeFontPadding: false,
  },
});
