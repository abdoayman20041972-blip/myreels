import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { isLockSuppressed, shouldLockOnResume } from '@/domain/lockLogic';
import { pwLockRemainingMs } from '@/domain/vaultCrypto';
import { useLockStore } from '@/state/lockStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { authenticateUser, authBusy, isBiometricAvailable } from '@/services/appLock';
import { clearDecryptedUriCache } from '@/services/vaultCrypto';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { useAccent, withAlpha } from '@/ui/useAccent';
import { absoluteFill, colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';

/**
 * v2.1 — full-screen lock overlay.
 *
 * - Rendered only while appLockEnabled && locked (zIndex 1000, pure black —
 *   nothing of the app is visible behind it).
 * - Auto-prompts the biometric dialog when it becomes locked; the button can
 *   re-trigger it after a cancel.
 * - v6.0 — PIN MODE: when an app-lock PIN is set (settings → الخصوصية), the
 *   gate shows an on-screen 4-digit keypad (no system keyboard — instant,
 *   never jumps). Biometrics stay available as a one-tap alternative when the
 *   device has any; on devices WITHOUT biometrics the PIN is the only lock
 *   method that can be enabled at all. 5 wrong entries cool down for 30s.
 * - AppState: on background store the timestamp + relock the hidden-folder
 *   session; on active re-lock per the timeout policy (ignoring events while
 *   a system auth prompt is on screen).
 * - v3.0: a SYSTEM dialog in flight (bulk delete/export confirm on Android
 *   13+) suppresses re-locking too, plus a 2.5s grace window after it closes
 *   — the fingerprint is ONLY for app entry and hidden-folder entry, never
 *   for a move/delete the user just confirmed.
 * - Hardware back is swallowed while locked.
 */
export function AppLockGate(): React.JSX.Element | null {
  const locked = useLockStore((s) => s.locked);
  const appLockEnabled = useSettingsStore((s) => s.appLockEnabled);
  const appLockPinHash = useSettingsStore((s) => s.appLockPinHash);
  const accent = useAccent();
  const backgroundedAtRef = useRef<number | null>(null);
  const promptingRef = useRef(false);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        backgroundedAtRef.current = Date.now();
        useUiStore.getState().setHiddenUnlocked(false);
      } else if (state === 'active') {
        const s = useSettingsStore.getState();
        const ui = useUiStore.getState();
        if (
          s.appLockEnabled &&
          !authBusy &&
          !isLockSuppressed(ui.systemDialogActive, ui.lockSuppressedUntil, Date.now()) &&
          shouldLockOnResume(backgroundedAtRef.current, Date.now(), s.lockTimeoutSec)
        ) {
          useLockStore.getState().setLocked(true);
        }
      }
    });
    return () => sub.remove();
  }, []);

  const runPrompt = () => {
    if (promptingRef.current) {
      return;
    }
    promptingRef.current = true;
    void (async () => {
      const ok = await authenticateUser(strings.lockPrompt, strings.cancel);
      promptingRef.current = false;
      if (ok) {
        useLockStore.getState().setLocked(false);
      }
    })();
  };

  // Auto-prompt when the lock engages (biometrics only make sense when the
  // device has some — checked async, once per lock).
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  useEffect(() => {
    if (!locked) {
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
  }, [locked]);

  useEffect(() => {
    if (locked && appLockEnabled && biometricAvailable) {
      runPrompt();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked, appLockEnabled, biometricAvailable]);

  // Block the hardware back button while locked.
  useEffect(() => {
    if (!locked) {
      return undefined;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [locked]);

  // v5.7 — engaging the lock wipes the decrypted-uri LRU: plaintext vault
  // photos must not outlive the lock overlay in memory (the 24 MB cache
  // survived before — a privacy gap in a privacy-focused app).
  useEffect(() => {
    if (locked) {
      clearDecryptedUriCache();
    }
  }, [locked]);

  if (!locked || !appLockEnabled) {
    return null;
  }

  // ── v6.0 PIN mode ────────────────────────────────────────────────────────
  if (appLockPinHash != null) {
    return (
      <AppLockPinScreen
        biometricAvailable={biometricAvailable}
        onBiometric={runPrompt}
        onUnlocked={() => useLockStore.getState().setLocked(false)}
      />
    );
  }

  // ── Biometric-only mode (the pre-v6.0 screen) ──────────────────────────
  return (
    <View style={styles.overlay}>
      <Icon name="lock-closed" size={56} color={accent} />
      <Text style={styles.title}>{strings.appName}</Text>
      <Text style={styles.message}>{strings.lockedTitle}</Text>
      {biometricAvailable ? (
        <Pressable
          style={[styles.button, { backgroundColor: withAlpha(accent, 0.18), borderColor: accent }]}
          onPress={runPrompt}
          accessibilityLabel={strings.unlockWithFingerprint}
        >
          <Icon name="finger-print" size={22} color={accent} />
          <Text style={[styles.buttonText, { color: accent }]}>{strings.unlockWithFingerprint}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The v6.0 PIN lock screen: dots + a custom 3x4 keypad + optional biometrics. */
function AppLockPinScreen({
  biometricAvailable,
  onBiometric,
  onUnlocked,
}: {
  biometricAvailable: boolean;
  onBiometric: () => void;
  onUnlocked: () => void;
}): React.JSX.Element {
  const accent = useAccent();
  const [digits, setDigits] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lockRemainingMs, setLockRemainingMs] = useState(0);
  const locked = lockRemainingMs > 0;
  const shake = useRef(new Animated.Value(0)).current;

  // Seed + tick the lockout countdown (session state survives re-locks).
  useEffect(() => {
    setLockRemainingMs(
      pwLockRemainingMs(useSettingsStore.getState().appLockPinLockUntil, Date.now()),
    );
    setDigits('');
    setError(null);
  }, []);
  useEffect(() => {
    if (!locked) {
      return undefined;
    }
    const timer = setInterval(() => {
      setLockRemainingMs(
        pwLockRemainingMs(useSettingsStore.getState().appLockPinLockUntil, Date.now()),
      );
    }, 500);
    return () => clearInterval(timer);
  }, [locked]);

  const showError = (message: string) => {
    setError(message);
    shake.setValue(0);
    Animated.sequence([
      Animated.timing(shake, { toValue: 10, duration: 55, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -10, duration: 55, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 6, duration: 55, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 55, useNativeDriver: true }),
    ]).start();
  };

  const submit = async (pin: string) => {
    if (busy) {
      return;
    }
    setBusy(true);
    const ok = await useSettingsStore.getState().verifyAppLockPin(pin);
    setBusy(false);
    if (ok) {
      useSettingsStore.getState().resetAppLockPinFailures();
      onUnlocked();
      return;
    }
    const next = useSettingsStore.getState().registerAppLockPinFailure();
    if (next.lockedUntil > 0) {
      setLockRemainingMs(pwLockRemainingMs(next.lockedUntil, Date.now()));
    }
    showError(strings.appPinWrong);
    setDigits('');
  };

  const pressDigit = (d: string) => {
    if (locked || busy) {
      return;
    }
    setError(null);
    const next = (digits + d).slice(0, 4);
    setDigits(next);
    if (next.length === 4) {
      // Small delay so the 4th dot paints before the (slow) PBKDF2 verify.
      setTimeout(() => void submit(next), 120);
    }
  };

  const deleteDigit = () => {
    if (locked || busy) {
      return;
    }
    setError(null);
    setDigits(digits.slice(0, -1));
  };

  return (
    <View style={styles.overlay}>
      <Icon name="lock-closed" size={44} color={accent} />
      <Text style={styles.title}>{strings.appName}</Text>
      <Text style={styles.message}>{strings.appPinEnter}</Text>

      <Animated.View style={[styles.dotsRow, { transform: [{ translateX: shake }] }]}>
        {[0, 1, 2, 3].map((i) => (
          <View
            key={i}
            style={[
              styles.dot,
              i < digits.length ? { backgroundColor: accent } : null,
              error != null ? { borderColor: accent } : null,
            ]}
          />
        ))}
      </Animated.View>

      {error ? <Text style={[styles.errorText, { color: accent }]}>{error}</Text> : null}
      {locked ? (
        <Text style={[styles.errorText, { color: accent }]}>
          {strings.pwLockoutShort.replace('%1', String(Math.ceil(lockRemainingMs / 1000)))}
        </Text>
      ) : null}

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
        <View style={styles.key} />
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
          disabled={locked || busy}
          accessibilityLabel={strings.appPinDeleteDigit}
        >
          <Icon name="backspace-outline" size={26} color={colors.text} />
        </Pressable>
      </View>

      {biometricAvailable ? (
        <Pressable
          style={[styles.button, { backgroundColor: withAlpha(accent, 0.18), borderColor: accent }]}
          onPress={onBiometric}
          accessibilityLabel={strings.unlockWithFingerprint}
        >
          <Icon name="finger-print" size={22} color={accent} />
          <Text style={[styles.buttonText, { color: accent }]}>{strings.unlockWithFingerprint}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...absoluteFill,
    backgroundColor: '#000000',
    zIndex: 1000,
    elevation: 1000,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    paddingHorizontal: spacing.xl,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
    marginTop: spacing.sm,
  },
  message: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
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
  },
  // ── v6.0 PIN screen ──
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
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: 264,
    justifyContent: 'center',
    gap: spacing.md,
    marginTop: spacing.xs,
  },
  key: {
    width: 76,
    height: 76,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyPressed: {
    backgroundColor: withAlpha('#FFFFFF', 0.14),
  },
  keyText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 26,
  },
});
