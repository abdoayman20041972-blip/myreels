import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Sheet, SheetHandle } from '@/ui/Sheet';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { useAccent, withAlpha } from '@/ui/useAccent';
import { useKeyboardLift } from '@/ui/useKeyboardLift';
import { authenticateUser } from '@/services/appLock';
import { useSettingsStore } from '@/state/settingsStore';
import { pwLockRemainingMs } from '@/domain/vaultCrypto';
import { colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';

/** What the prompt is being used for. */
export type PasswordPromptMode = 'verify' | 'set' | 'change' | 'remove';

/** v6.0 — which secret the prompt edits: the hidden-folder password (the
 * original owner) or the app-lock PIN. */
export type PasswordPromptTarget = 'hidden' | 'app';

type PasswordPromptProps = {
  visible: boolean;
  mode: PasswordPromptMode;
  onClose: () => void;
  /** Called once the flow completes; true = the action succeeded. */
  onDone: (ok: boolean) => void;
  /** v6.0 — hidden-folder password (default) or app-lock PIN. */
  target?: PasswordPromptTarget;
};

const MIN_LENGTH = 4;

/**
 * v2.1 — hidden-folder password prompt (Modal sheet).
 *
 * - verify:  type the current password.
 * - set:     choose a new password (enter + confirm).
 * - change:  verify the old one first (or biometric "forgot"), then set a new.
 * - remove:  verify the old one first (or biometric "forgot"), then clear it.
 *
 * The «نسيت كلمة السر؟» link runs the device biometric/PIN; on success the
 * user may set a NEW password directly (or finish the removal).
 */
export function PasswordPrompt({ visible, mode, onClose, onDone, target = 'hidden' }: PasswordPromptProps): React.JSX.Element {
  const accent = useAccent();
  const isApp = target === 'app';
  const maxLength = isApp ? 4 : 32;
  const [step, setStep] = useState<'entry' | 'new'>('entry');
  const [value, setValue] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // v4.2 — super security: 5 wrong entries lock the prompt for 30s.
  const [lockRemainingMs, setLockRemainingMs] = useState(0);
  const locked = lockRemainingMs > 0;
  const shake = useRef(new Animated.Value(0)).current;
  const wrapRef = useRef<ComponentRef<typeof View>>(null);
  const lift = useKeyboardLift(wrapRef, visible, 20);

  // Reset on every open / mode change.
  useEffect(() => {
    setStep(mode === 'set' ? 'new' : 'entry');
    setValue('');
    setConfirm('');
    setError(null);
    setBusy(false);
    // Seed the countdown from the session store (a lock survives closing
    // and reopening the sheet — that is the point of a lockout).
    setLockRemainingMs(
      pwLockRemainingMs(
        isApp
          ? useSettingsStore.getState().appLockPinLockUntil
          : useSettingsStore.getState().hiddenPwLockUntil,
        Date.now(),
      ),
    );
  }, [visible, mode, isApp]);

  // Countdown ticker — one interval while locked, none when free.
  const lockedNow = lockRemainingMs > 0;
  useEffect(() => {
    if (!lockedNow) {
      return undefined;
    }
    const timer = setInterval(() => {
      setLockRemainingMs(
        pwLockRemainingMs(
          isApp
            ? useSettingsStore.getState().appLockPinLockUntil
            : useSettingsStore.getState().hiddenPwLockUntil,
          Date.now(),
        ),
      );
    }, 500);
    return () => clearInterval(timer);
  }, [lockedNow, isApp]);

  const showError = (message: string) => {
    setError(message);
    shake.setValue(0);
    Animated.sequence([
      Animated.timing(shake, { toValue: 8, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -8, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 5, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 50, useNativeDriver: true }),
    ]).start();
  };

  const finish = (ok: boolean) => {
    onDone(ok);
  };

  const submitEntry = async () => {
    if (locked || busy) {
      return;
    }
    const pw = value.trim();
    if (!pw) {
      return;
    }
    setBusy(true);
    const ok = isApp
      ? await useSettingsStore.getState().verifyAppLockPin(pw)
      : await useSettingsStore.getState().verifyHiddenPassword(pw);
    setBusy(false);
    if (!ok) {
      // v4.2 — register the miss; the 5th consecutive one engages the 30s
      // cooldown (stored in the session state, so closing the sheet does
      // not reset the attempt counter).
      const next = isApp
        ? useSettingsStore.getState().registerAppLockPinFailure()
        : useSettingsStore.getState().registerHiddenPwFailure();
      if (next.lockedUntil > 0) {
        setLockRemainingMs(pwLockRemainingMs(next.lockedUntil, Date.now()));
      }
      showError(strings.wrongPassword);
      return;
    }
    if (isApp) {
      useSettingsStore.getState().resetAppLockPinFailures();
    } else {
      useSettingsStore.getState().resetHiddenPwFailures();
    }
    setLockRemainingMs(0);
    if (mode === 'verify') {
      finish(true);
    } else if (mode === 'remove') {
      setBusy(true);
      if (isApp) {
        await useSettingsStore.getState().clearAppLockPin();
      } else {
        await useSettingsStore.getState().clearHiddenPassword();
      }
      setBusy(false);
      finish(true);
    } else {
      // change: verified the old one — move on to the new-password step.
      setStep('new');
      setValue('');
      setConfirm('');
      setError(null);
    }
  };

  const submitNew = async () => {
    const pw = value.trim();
    const pw2 = confirm.trim();
    if (isApp ? !/^\d{4}$/.test(pw) : pw.length < MIN_LENGTH) {
      showError(isApp ? strings.appPinMustBe4 : strings.passwordTooShort);
      return;
    }
    if (pw !== pw2) {
      showError(strings.passwordsDontMatch);
      return;
    }
    setBusy(true);
    if (isApp) {
      await useSettingsStore.getState().setAppLockPin(pw);
    } else {
      await useSettingsStore.getState().setHiddenPassword(pw);
    }
    setBusy(false);
    finish(true);
  };

  const forgot = async () => {
    setBusy(true);
    const ok = await authenticateUser(strings.lockPrompt, strings.cancel);
    setBusy(false);
    if (!ok) {
      return;
    }
    // Biometric identity confirmed: skip the old-password check.
    if (mode === 'verify' || mode === 'remove') {
      if (mode === 'remove') {
        setBusy(true);
        if (isApp) {
          await useSettingsStore.getState().clearAppLockPin();
        } else {
          await useSettingsStore.getState().clearHiddenPassword();
        }
        setBusy(false);
      }
      finish(true);
    } else {
      setStep('new');
      setValue('');
      setConfirm('');
      setError(null);
    }
  };

  const isEntry = step === 'entry';
  const canSubmit = !locked && (isEntry ? value.trim().length > 0 : value.trim().length > 0 && confirm.trim().length > 0);

  return (
    <Sheet visible={visible} onClose={onClose}>
      <View ref={wrapRef} style={[styles.wrap, { paddingBottom: lift }]}>
        <SheetHandle />
        <Text style={styles.title}>
          {isApp
            ? mode === 'set'
              ? strings.appPinSet
              : mode === 'change'
                ? strings.appPinChange
                : mode === 'remove'
                  ? strings.appPinRemove
                  : strings.appPinEnter
            : mode === 'set'
              ? strings.setPassword
              : mode === 'change'
                ? strings.changePassword
                : mode === 'remove'
                  ? strings.removePassword
                  : strings.hiddenPassword}
        </Text>
        <Animated.View style={{ transform: [{ translateX: shake }] }}>
          <TextInput
            style={[styles.input, error != null && { borderColor: accent }]}
            value={value}
            onChangeText={(t) => {
              setValue(t);
              setError(null);
            }}
            placeholder={isEntry ? (isApp ? strings.appPinEnter : strings.enterPassword) : isApp ? strings.appPinSet : strings.setPassword}
            placeholderTextColor={colors.textSecondary}
            secureTextEntry
            keyboardType="number-pad"
            autoCorrect={false}
            autoCapitalize="none"
            maxLength={maxLength}
            editable={!busy}
            accessibilityLabel={isEntry ? strings.enterPassword : strings.setPassword}
          />
          {!isEntry ? (
            <TextInput
              style={[styles.input, styles.confirmInput, error != null && { borderColor: accent }]}
              value={confirm}
              onChangeText={(t) => {
                setConfirm(t);
                setError(null);
              }}
              placeholder={strings.confirmPassword}
              placeholderTextColor={colors.textSecondary}
              secureTextEntry
              keyboardType="number-pad"
              autoCorrect={false}
              autoCapitalize="none"
              maxLength={maxLength}
              editable={!busy}
              accessibilityLabel={strings.confirmPassword}
            />
          ) : null}
          {error ? <Text style={[styles.error, { color: accent }]}>{error}</Text> : null}
          {locked && isEntry ? (
            <Text style={[styles.error, { color: accent }]}>
              {strings.pwLockoutShort.replace(
                '%1',
                String(Math.ceil(lockRemainingMs / 1000)),
              )}
            </Text>
          ) : null}
        </Animated.View>
        <View style={styles.actions}>
          <Pressable style={styles.secondaryButton} onPress={onClose} disabled={busy}>
            <Text style={styles.secondaryText}>{strings.cancel}</Text>
          </Pressable>
          <Pressable
            style={[styles.primaryButton, !canSubmit && styles.disabled, { backgroundColor: canSubmit ? accent : colors.disabled }]}
            onPress={() => void (isEntry ? submitEntry() : submitNew())}
            disabled={!canSubmit || busy}
            accessibilityLabel={strings.confirm}
          >
            <Text style={styles.primaryText}>{strings.confirm}</Text>
          </Pressable>
        </View>
        {mode !== 'set' ? (
          <Pressable style={styles.forgot} onPress={() => void forgot()} disabled={busy}>
            <Icon name="finger-print" size={16} color={withAlpha(accent, 1)} />
            <Text style={[styles.forgotText, { color: accent }]}>{strings.forgotPassword}</Text>
          </Pressable>
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.lg,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  input: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    paddingHorizontal: spacing.md,
    minHeight: 48,
    textAlign: 'center',
    letterSpacing: 4,
  },
  confirmInput: {
    marginTop: spacing.sm,
  },
  error: {
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  primaryButton: {
    flex: 1,
    borderRadius: radius.card,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
  },
  secondaryButton: {
    flex: 1,
    borderRadius: radius.card,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  secondaryText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  disabled: {
    opacity: 0.6,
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
