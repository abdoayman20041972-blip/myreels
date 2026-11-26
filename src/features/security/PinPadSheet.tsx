import { useCallback, useEffect, useState } from 'react';
import { setDecoyPin, verifyDecoyPin } from '@/services/decoyPin';
import { saveOwnDecoySecret, verifyOwnDecoySecret } from '@/services/decoySelf';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { Icon } from '@/ui/Icon';
import { authenticateUser } from '@/services/appLock';
import { useSettingsStore } from '@/state/settingsStore';
import { pwLockRemainingFromNow } from '@/domain/vaultCrypto';
import { withVerifyTimeout, VerifyTimeoutError } from '@/domain/verifyWatchdog';
import { appendErrorLog } from '@/ui/errorLog';
import { hapticError, hapticSelect, hapticSuccess } from '@/ui/haptics';
import { strings } from '@/ui/strings.ar';
import { useAccent, withAlpha, accentInk } from '@/ui/useAccent';
import { brandViolet, colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';
import type { SecretSheetResult } from './PasswordSheet';

/** What the sheet is being used for (mirrors the other secret sheets).
 * v6.9 — 'remove' is GONE: with the method model, clearing the active
 * method's secret would strand the lock; disabling goes through the
 * settings' «إيقاف القفل» (which verifies first, then wipes everything). */
export type PinPadMode = 'verify' | 'set' | 'change';

type PinPadSheetProps = {
  visible: boolean;
  mode: PinPadMode;
  onClose: () => void;
  onDone: (result: SecretSheetResult) => void;
  /** Offer the «إضافة البصمة أيضًا؟» step after a successful set/change. */
  offerBiometric?: boolean;
  /** prompt 5: 'decoy' saves the entered PIN as the DECOY PIN (mode 'set' only). */
  target?: 'real' | 'decoy' | 'decoy-self';
};

/**
 * v6.2 — the app-lock PIN flows in settings, finally on the SAME custom
 * keypad the lock screen uses (the v6.1 flow opened a system-keyboard
 * prompt — «ux سئ جدا»).
 *
 * - set:    new PIN → confirm it → (v6.9: optional biometric step) → saved.
 * - change: verify the old one → new + confirm.
 * - verify: just prove knowledge of the PIN (e.g. before disabling the lock).
 *
 * The 4th digit auto-submits every step; the check key re-submits. v6.5: the
 * verify is one NATIVE SHA-256 (pin1$ — services/appPin). v6.9: WRONG
 * attempts feed the SHARED method-agnostic 5-tries → 30s counter, and the
 * «نسيت؟» escape runs the biometric ONLY when the lock's biometric
 * companion is on — that is the single recovery path; without it the set
 * step shows the reinstall warning instead (no recovery exists).
 *
 * The parent mounts this with key={mode}: every flow starts from a FRESH
 * component instance (no reset effect needed — that pattern is an error
 * under react-hooks/set-state-in-effect).
 */
export function PinPadSheet({
  visible,
  mode,
  onClose,
  onDone,
  offerBiometric = false,
  target = 'real',
}: PinPadSheetProps): React.JSX.Element {
  const accent = useAccent();
  const appLockBiometricAlso = useSettingsStore((s) => s.appLockBiometricAlso);
  // 'entry' → 'new' → 'confirm' → ('biometric'?); change starts at entry.
  const [step, setStep] = useState<'entry' | 'new' | 'confirm' | 'biometric'>(
    mode === 'set' ? 'new' : 'entry',
  );
  const [digits, setDigits] = useState('');
  const [newPin, setNewPin] = useState('');
  const [phase, setPhase] = useState<'idle' | 'verifying' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [lockRemainingMs, setLockRemainingMs] = useState(0);
  /** v6.4 — live seconds counter while a step verifies. */
  const [busySeconds, setBusySeconds] = useState(0);
  const locked = lockRemainingMs > 0;
  const busy = phase === 'verifying';
  // v6.9 — the Animated values live in lazy useState slots (one instance,
  // no render-phase ref access).
  const [shake] = useState(() => new Animated.Value(0));
  const [dotPop] = useState(() => new Animated.Value(1));

  // Seed the wrong-entry cooldown from the session store (async hop — the
  // set-state-in-effect rule forbids a direct call in the effect body).
  useEffect(() => {
    const id = setTimeout(() => {
      setLockRemainingMs(pwLockRemainingFromNow(useSettingsStore.getState().appLockLockUntil));
    }, 0);
    return () => clearTimeout(id);
  }, []);

  // Countdown ticker while the wrong-entry cooldown is live.
  useEffect(() => {
    if (!locked) {
      return undefined;
    }
    const timer = setInterval(() => {
      setLockRemainingMs(pwLockRemainingFromNow(useSettingsStore.getState().appLockLockUntil));
    }, 500);
    return () => clearInterval(timer);
  }, [locked]);

  // v6.4 — tick the busy-seconds counter while a step verifies. (The reset
  // rides a setTimeout(0) hop — the set-state-in-effect rule.)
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

  const showError = useCallback(
    (text: string) => {
      setPhase('error');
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
        setPhase('idle');
        setDigits('');
      }, 650);
    },
    [shake],
  );

  const titleFor = (): string => {
    if (step === 'entry') {
      return mode === 'change' ? strings.appPinChange : strings.appPinEnter;
    }
    if (step === 'new') {
      return strings.appPinSetNew;
    }
    if (step === 'confirm') {
      return strings.appPinConfirmNew;
    }
    return strings.lockOfferBiometric;
  };

  // ── step engines ─────────────────────────────────────────────────────────
  const submitEntry = async (pin: string) => {
    setPhase('verifying');
    setMessage(strings.appPinChecking);
    try {
      // v6.4 — the watchdog ceiling: never an eternal «جارٍ التحقق…».
      if (target === 'decoy-self') {
        // Inside a decoy session: check the DECOY pin only, never the real
        // one or the real lockout counter.
        if (!(await withVerifyTimeout(verifyOwnDecoySecret('pin', pin)))) {
          showError(strings.appPinWrong);
          return;
        }
      } else {
        const ok = await withVerifyTimeout(useSettingsStore.getState().verifyAppLockPin(pin));
        if (!ok) {
          const next = useSettingsStore.getState().registerAppLockFailure();
          if (next.lockedUntil > 0) {
            setLockRemainingMs(pwLockRemainingFromNow(next.lockedUntil));
          }
          showError(strings.appPinWrong);
          return;
        }
        useSettingsStore.getState().resetAppLockFailures();
      }
      if (mode === 'verify') {
        onDone({ ok: true });
        return;
      }
      // change → pick the new one now.
      setStep('new');
      setDigits('');
      setPhase('idle');
      setMessage(null);
    } catch (error) {
      if (error instanceof VerifyTimeoutError) {
        appendErrorLog({
          message: '[appLock] settings PIN verify watchdog fired (12s) — UI recovered',
        });
        showError(strings.appPinSlow);
      } else {
        showError(strings.appPinError);
      }
    }
  };

  const submitNew = async (pin: string) => {
    setNewPin(pin);
    setStep('confirm');
    setDigits('');
    setPhase('idle');
    setMessage(null);
  };

  const submitConfirm = async (pin: string) => {
    if (pin !== newPin) {
      showError(strings.passwordsDontMatch);
      setStep('new');
      setTimeout(() => setDigits(''), 0);
      return;
    }
    setPhase('verifying');
    setMessage(strings.appPinChecking);
    try {
      if (target === 'decoy-self') {
        if (!/^\d{4}$/.test(pin)) {
          showError(strings.appPinMustBe4);
          setStep('new');
          return;
        }
        const res = await withVerifyTimeout(saveOwnDecoySecret('pin', pin));
        if (res === 'ok') {
          hapticSuccess();
          onDone({ ok: true, biometricAlso: false });
          return;
        }
        showError(strings.appPinMustBe4);
        setStep('new');
        return;
      }
      if (target === 'decoy') {
        const settings = useSettingsStore.getState();
        const res = await withVerifyTimeout(
          setDecoyPin(pin, {
            lockMethod: settings.appLockMethod,
            verifyRealPin: settings.verifyAppLockPin,
          }),
        );
        if (res === 'ok') {
          hapticSuccess();
          onDone({ ok: true, biometricAlso: false });
          return;
        }
        showError(res === 'same-as-real' ? strings.decoySameAsReal : strings.appPinMustBe4);
        setStep('new');
        return;
      }
      // Prompt 5: the REAL PIN may never equal the decoy PIN (the real one
      // would win silently and the decoy would stop working).
      if (await withVerifyTimeout(verifyDecoyPin(pin))) {
        showError(strings.realSameAsDecoy);
        setStep('new');
        return;
      }
      // v6.4 — watchdog here too (the SET path grinds the same KDF).
      const ok = await withVerifyTimeout(useSettingsStore.getState().setAppLockPin(pin));
      if (!ok) {
        showError(strings.appPinMustBe4);
        setStep('new');
        return;
      }
      hapticSuccess();
      if (offerBiometric) {
        // The activation flow's biometric step (v6.9): one proof that the
        // fingerprint works, then the caller enables the lock with the
        // outcome.
        setStep('biometric');
        setDigits('');
        setPhase('idle');
        setMessage(null);
        return;
      }
      onDone({ ok: true, biometricAlso: false });
    } catch (error) {
      if (error instanceof VerifyTimeoutError) {
        appendErrorLog({
          message: '[appLock] settings PIN set watchdog fired (12s) — UI recovered',
        });
        showError(strings.appPinSlow);
      } else {
        showError(strings.appPinError);
      }
    }
  };

  const addBiometric = async () => {
    if (busy) {
      return;
    }
    // The companion proof must be the FINGERPRINT itself — the device PIN
    // fallback stays off (v6.9 spec).
    const ok = await authenticateUser(strings.lockBiometricVerifyPrompt, strings.cancel, {
      disableDeviceFallback: true,
    });
    onDone({ ok: true, biometricAlso: ok });
  };

  const submit = (pin: string) => {
    if (step === 'entry') {
      return void submitEntry(pin);
    }
    if (step === 'new') {
      return void submitNew(pin);
    }
    return void submitConfirm(pin);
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
      // Let the 4th dot paint before the (chunked) verify starts.
      setTimeout(() => submit(next), 90);
    }
  };

  const deleteDigit = () => {
    if (locked || busy || phase === 'error' || digits.length === 0) {
      return;
    }
    hapticSelect();
    setDigits(digits.slice(0, -1));
  };

  const forgot = async () => {
    if (busy) {
      return;
    }
    // Only reachable when the biometric companion is on (the rendered gate):
    // device identity confirmed → skip the old-PIN check and set a new one.
    const ok = await authenticateUser(strings.lockPrompt, strings.cancel, {
      disableDeviceFallback: true,
    });
    if (!ok) {
      return;
    }
    if (mode === 'verify') {
      onDone({ ok: true });
    } else {
      // change: go straight to picking a new PIN.
      setStep('new');
      setDigits('');
      setPhase('idle');
      setMessage(null);
    }
  };

  const canConfirm = digits.length === 4 && !locked && !busy && phase !== 'error';

  const dotFill = (i: number): string | undefined => {
    if (phase === 'error') {
      return colors.danger;
    }
    return i < digits.length ? accent : undefined;
  };

  return (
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
              <Text style={styles.statusText}>‏{message ?? strings.appPinWrong}</Text>
            ) : locked ? (
              <Text style={styles.statusText}>
                {strings.pwLockoutShort.replace('%1', String(Math.ceil(lockRemainingMs / 1000)))}
              </Text>
            ) : (
              <Text style={styles.hint}>
                {busy
                  ? strings.appPinCheckingSecs.replace('%1', String(busySeconds))
                  : step === 'new' && !appLockBiometricAlso
                    ? strings.lockForgetWarning
                    : strings.appPinHint}
              </Text>
            )}

            <View style={styles.keypad}>
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <Pressable
                  key={d}
                  style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
                  onPress={() => pressDigit(d)}
                  disabled={locked || busy}
                  accessibilityLabel={d}
                >
                  <Text style={styles.keyText}>{d}</Text>
                </Pressable>
              ))}
              <Pressable
                style={({ pressed }) => [
                  styles.key,
                  canConfirm ? styles.keyConfirm : styles.keyGhost,
                  pressed && styles.keyPressed,
                ]}
                onPress={() => (canConfirm ? submit(digits) : hapticSelect())}
                disabled={!canConfirm}
                accessibilityLabel={strings.appPinUnlock}
                accessibilityRole="button"
              >
                <Icon
                  name="checkmark"
                  size={26}
                  color={canConfirm ? colors.onInk : colors.textSecondary}
                />
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
                onPress={() => pressDigit('0')}
                disabled={locked || busy}
                accessibilityLabel="0"
              >
                <Text style={styles.keyText}>0</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
                onPress={deleteDigit}
                disabled={locked || busy || digits.length === 0}
                accessibilityLabel={strings.appPinDeleteDigit}
              >
                <Icon name="backspace-outline" size={26} color={colors.text} />
              </Pressable>
            </View>

            {step === 'entry' && appLockBiometricAlso ? (
              <Pressable style={styles.forgot} onPress={() => void forgot()} disabled={busy}>
                <Icon name="finger-print" size={16} color={accent} />
                <Text style={[styles.forgotText, { color: accentInk(accent) }]}>
                  {strings.lockForgotSecret}
                </Text>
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
    alignItems: 'center',
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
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
  statusText: {
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    minHeight: 20,
    color: colors.danger,
    textAlign: 'center',
  },
  hint: {
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    minHeight: 20,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: 276,
    justifyContent: 'center',
    gap: spacing.md,
    marginTop: spacing.sm,
    // v7.0.1 — the user wants 1 on the RIGHT (3-2-1 across): RTL on purpose.
    direction: 'rtl',
  },
  key: {
    width: 80,
    height: 80,
    borderRadius: radius.pill,
    // v6.2 — GLASS keys, matching the lock screen keypad exactly.
    // Light identity: plain numerals, no circles around the keys.
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyPressed: {
    backgroundColor: colors.washPressed,
    transform: [{ scale: 0.94 }],
  },
  keyConfirm: {
    // v6.7 — the ACTIVE confirm key wears the brand violet (the one
    // activation color), matching every switch track and primary CTA.
    backgroundColor: brandViolet,
    borderColor: brandViolet,
  },
  keyGhost: {
    backgroundColor: 'transparent',
  },
  keyText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 26,
    // v6.8.2 — digits center optically under every family.
    includeFontPadding: false,
  },
  bioStep: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingBottom: spacing.md,
    alignSelf: 'stretch',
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
  },
  forgotText: {
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
});
