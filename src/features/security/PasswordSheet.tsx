import { useCallback, useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { authenticateUser } from '@/services/appLock';
import { useSettingsStore } from '@/state/settingsStore';
import { pwLockRemainingFromNow } from '@/domain/vaultCrypto';
import { isReservedLockSecretLive } from '@/services/reservedLockSecret';
import { withVerifyTimeout, VerifyTimeoutError } from '@/domain/verifyWatchdog';
import { appendErrorLog } from '@/ui/errorLog';
import { hapticError, hapticSuccess } from '@/ui/haptics';
import { saveOwnDecoySecret, verifyOwnDecoySecret } from '@/services/decoySelf';
import { setDecoySecret, verifyDecoySecret } from '@/services/decoyPin';
import { PepperUnavailableError } from '@/services/appPin';
import { strings } from '@/ui/strings.ar';
import { useAccent, withAlpha, accentInk } from '@/ui/useAccent';
import { brandViolet, colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';

/** What the sheet is being used for (mirrors PinPadMode). */
export type PasswordSheetMode = 'verify' | 'set' | 'change';

/** v6.9 — what a finished SET flow reports back to the caller. */
export type SecretSheetResult = {
  ok: boolean;
  /** Only meaningful for a set/change that succeeded: whether the biometric
   *  companion was requested AND verified in the sheet's final step. */
  biometricAlso?: boolean;
};

type PasswordSheetProps = {
  visible: boolean;
  mode: PasswordSheetMode;
  onClose: () => void;
  onDone: (result: SecretSheetResult) => void;
  /** Offer the «إضافة البصمة أيضًا؟» step after a successful set/change
   *  (activation flow). The biometric hardware was checked by the caller. */
  offerBiometric?: boolean;
  /** Prompt 5: 'decoy' saves the DECOY password instead of the lock's. */
  target?: 'real' | 'decoy' | 'decoy-self';
};

/**
 * v6.9 — the app-lock PASSWORD flows in settings (a primary lock method now,
 * not a hidden-folder feature).
 *
 * - set:    new password → confirm it → (optional biometric step) → saved.
 * - change: verify the old one → new + confirm.
 * - verify: just prove knowledge (before disabling the lock / switching the
 *           method / weakening the biometric companion).
 *
 * The secret is verified through settingsStore (salted PBKDF2, same scheme
 * as the hidden-folder password); WRONG attempts feed the SHARED 5-tries →
 * 30s lockout counter (method-agnostic since v6.9). The «نسيت السر؟»
 * escape runs the biometric — it is only RENDERED when the lock's biometric
 * companion is on (that is the documented recovery path); with no companion
 * there is no recovery, and the set step shows the reinstall warning.
 */
export function PasswordSheet({
  visible,
  mode,
  onClose,
  onDone,
  offerBiometric = false,
  target = 'real',
}: PasswordSheetProps): React.JSX.Element {
  const accent = useAccent();
  const appLockBiometricAlso = useSettingsStore((s) => s.appLockBiometricAlso);
  // 'entry' → ('new' → 'confirm' → 'biometric'?)* — the asterisk: a mismatch
  // or a too-short pick restarts at 'new'.
  const [step, setStep] = useState<'entry' | 'new' | 'confirm' | 'biometric'>(
    mode === 'set' ? 'new' : 'entry',
  );
  const [draft, setDraft] = useState('');
  const [newPw, setNewPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [lockRemainingMs, setLockRemainingMs] = useState(() =>
    pwLockRemainingFromNow(useSettingsStore.getState().appLockLockUntil),
  );
  const locked = lockRemainingMs > 0;
  const [shake] = useState(() => new Animated.Value(0));

  // L-04 — live countdown while the shared lockout is engaged. The state
  // existed but NO ticker refreshed it, so the text froze at «30 ثانية»
  // forever and the input stayed disabled until the sheet was reopened
  // (PinPadSheet/AppLockGate always had this interval — copy it).
  useEffect(() => {
    if (!locked) {
      return undefined;
    }
    const timer = setInterval(() => {
      setLockRemainingMs(pwLockRemainingFromNow(useSettingsStore.getState().appLockLockUntil));
    }, 500);
    return () => clearInterval(timer);
  }, [locked]);

  // Deep-audit P0-2 — a reopen must start the flow FROM SCRATCH. The sheet's
  // CONTENT unmounts while hidden (Sheet renders null below `visible`), but
  // THIS component stays mounted in its parent, so `step`/`newPw`/`draft`
  // used to survive a close→reopen: a user who left the «set» flow at the
  // confirm step reopened straight into that stale confirm step. Reset the
  // whole flow (and re-read the lockout clock) every time the sheet opens.
  useEffect(() => {
    if (!visible) {
      return;
    }
    setStep(mode === 'set' ? 'new' : 'entry');
    setDraft('');
    setNewPw('');
    setBusy(false);
    setMessage(null);
    setError(false);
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
        setDraft('');
      }, 650);
    },
    [shake],
  );

  const titleFor = (): string => {
    if (step === 'entry') {
      return mode === 'change' ? strings.lockChangeSecret : strings.lockPasswordEnter;
    }
    if (step === 'new') {
      return strings.lockPasswordSetNew;
    }
    if (step === 'confirm') {
      return strings.lockPasswordConfirmNew;
    }
    return strings.lockOfferBiometric;
  };

  const submitEntry = async () => {
    if (busy || locked) {
      return;
    }
    setBusy(true);
    setMessage(strings.appPinChecking);
    try {
      if (target === 'decoy-self') {
        if (!(await withVerifyTimeout(verifyOwnDecoySecret('password', draft)))) {
          showError(strings.lockPasswordWrong);
          return;
        }
      } else {
        const ok = await withVerifyTimeout(useSettingsStore.getState().verifyAppLockPassword(draft));
        if (!ok) {
          const next = useSettingsStore.getState().registerAppLockFailure();
          if (next.lockedUntil > 0) {
            setLockRemainingMs(pwLockRemainingFromNow(next.lockedUntil));
          }
          showError(strings.lockPasswordWrong);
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
      setDraft('');
      setMessage(null);
    } catch (err) {
      if (err instanceof VerifyTimeoutError) {
        appendErrorLog({ message: '[appLock] password verify watchdog fired (12s)' });
        showError(strings.appPinSlow);
      } else if (err instanceof PepperUnavailableError) {
        showError(strings.keystoreUnreadable); // never counted, nothing saved
      } else {
        showError(strings.appPinError);
      }
    } finally {
      setBusy(false);
    }
  };

  const submitNew = async () => {
    // The facade arm text («123») and the LIVE entry key (a custom 3-8 digit
    // key can be 8 digits, so it can pass the length floor) are reserved:
    // typed inside a facade they arm the entry instead of unlocking —
    // refusing them here beats locking the user out of the facade entry.
    if (await isReservedLockSecretLive(draft.trim())) {
      showError(strings.lockPasswordReservedFacade);
      return;
    }
    // L-02 — the app-lock password spec is 8+ chars (the OLD 4-char floor
    // let trivially brute-forceable passwords lock the app).
    if (draft.trim().length < 8) {
      showError(strings.lockPasswordTooShort);
      return;
    }
    setNewPw(draft.trim());
    setStep('confirm');
    setDraft('');
    setMessage(null);
  };

  const submitConfirm = async () => {
    if (busy) {
      return;
    }
    if (draft.trim() !== newPw) {
      showError(strings.passwordsDontMatch);
      setStep('new');
      return;
    }
    setBusy(true);
    setMessage(strings.appPinChecking);
    try {
      // Checked again right before saving: the key may have changed since the
      // new-secret step, and this is the last gate for every target.
      if (await isReservedLockSecretLive(newPw)) {
        showError(strings.lockPasswordReservedFacade);
        setStep('new');
        return;
      }
      if (target === 'decoy-self') {
        const res = await withVerifyTimeout(saveOwnDecoySecret('password', newPw));
        if (res === 'ok') {
          hapticSuccess();
          onDone({ ok: true, biometricAlso: false });
          return;
        }
        showError(strings.lockPasswordTooShort);
        setStep('new');
        return;
      }
      if (target === 'decoy') {
        const settings = useSettingsStore.getState();
        const res = await withVerifyTimeout(
          setDecoySecret('password', newPw, {
            lockMethod: settings.appLockMethod,
            verifyReal: settings.verifyAppLockPassword,
          }),
        );
        if (res === 'ok') {
          hapticSuccess();
          onDone({ ok: true, biometricAlso: false });
          return;
        }
        showError(res === 'same-as-real' ? strings.decoySameAsReal : strings.lockPasswordTooShort);
        setStep('new');
        return;
      }
      // Prompt 5: the REAL password may never equal the decoy password.
      if (await withVerifyTimeout(verifyDecoySecret('password', newPw))) {
        showError(strings.realSameAsDecoy);
        setStep('new');
        return;
      }
      const ok = await withVerifyTimeout(useSettingsStore.getState().setAppLockPassword(newPw));
      if (!ok) {
        showError(strings.lockPasswordTooShort);
        setStep('new');
        return;
      }
      hapticSuccess();
      if (offerBiometric) {
        // The activation flow's biometric step: one proof that it works,
        // then the caller enables the lock with the outcome.
        setStep('biometric');
        setDraft('');
        setMessage(null);
        return;
      }
      onDone({ ok: true, biometricAlso: false });
    } catch (err) {
      if (err instanceof VerifyTimeoutError) {
        appendErrorLog({ message: '[appLock] password set watchdog fired (12s)' });
        showError(strings.appPinSlow);
      } else if (err instanceof PepperUnavailableError) {
        showError(strings.keystoreUnreadable); // never counted, nothing saved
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
    // The companion proof must be the FINGERPRINT itself — the device PIN
    // fallback stays off (v6.9 spec).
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
    // Only reachable when the biometric companion is on — that is the ONE
    // recovery path (it proves device identity, then the user sets a new
    // secret here; without it there is no recovery by design).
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
      setDraft('');
      setMessage(null);
    }
  };

  const canSubmit =
    !busy && !locked && !error && (step === 'entry' || step === 'new' || step === 'confirm')
      ? draft.trim().length > 0
      : false;

  // 8.2.0 — inline: the keyboard belongs to the app window, not to a Modal
  // Dialog window, so this sheet can actually see it and lift above it.
  return (
    <Sheet visible={visible} onClose={onClose} keyboardLift inline measureGap={false}>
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
            <Animated.View style={{ transform: [{ translateX: shake }], width: '100%' }}>
              <TextInput
                style={[styles.input, error && styles.inputError]}
                value={draft}
                onChangeText={setDraft}
                placeholder={
                  step === 'entry'
                    ? strings.lockPasswordEnter
                    : step === 'new'
                      ? strings.lockPasswordSetNew
                      : strings.lockPasswordConfirmNew
                }
                placeholderTextColor={colors.textSecondary}
                secureTextEntry
                autoCorrect={false}
                autoFocus
                editable={!busy && !locked}
                textAlign="right"
                returnKeyType="done"
                // L-10 — the keyboard's Done key submits, exactly like the
                // lock screen's password input always did.
                onSubmitEditing={() => {
                  if (!canSubmit) {
                    return;
                  }
                  if (step === 'entry') {
                    return void submitEntry();
                  }
                  if (step === 'new') {
                    return submitNew();
                  }
                  return void submitConfirm();
                }}
                accessibilityLabel={strings.lockPasswordEnter}
              />
            </Animated.View>

            {error ? (
              <Text style={styles.statusText}>‏{message ?? strings.lockPasswordWrong}</Text>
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
                    : ''}
              </Text>
            )}

            <Pressable
              style={[styles.submit, !canSubmit && styles.submitDisabled]}
              disabled={!canSubmit}
              onPress={() => {
                if (step === 'entry') {
                  return void submitEntry();
                }
                if (step === 'new') {
                  return submitNew();
                }
                return void submitConfirm();
              }}
              accessibilityRole="button"
              accessibilityLabel={strings.confirm}
            >
              <Text style={styles.submitText}>{strings.confirm}</Text>
            </Pressable>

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
  input: {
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
  inputError: {
    borderColor: colors.danger,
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
  submit: {
    minHeight: 48,
    borderRadius: radius.pill,
    backgroundColor: brandViolet,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.md,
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
