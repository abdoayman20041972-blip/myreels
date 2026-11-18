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
import { LinearGradient } from 'expo-linear-gradient';
import { isLockSuppressed, shouldLockOnResume } from '@/domain/lockLogic';
import { pwLockRemainingFromNow } from '@/domain/vaultCrypto';
import { withVerifyTimeout, VerifyTimeoutError } from '@/domain/verifyWatchdog';
import { appendErrorLog } from '@/ui/errorLog';
import { useLockStore } from '@/state/lockStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { authenticateUser, authBusy, isBiometricAvailable } from '@/services/appLock';
import { clearDecryptedUriCache } from '@/services/vaultCrypto';
import { Icon } from '@/ui/Icon';
import { hapticError, hapticSelect, hapticSuccess } from '@/ui/haptics';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { withAlpha } from '@/ui/theme';
import { absoluteFill, brandGradient, brandViolet, colors, fonts, fontSizes, radius, spacing } from '@/ui/theme';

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

/** The v6.1 PIN lock screen — rebuilt for SMOOTHNESS (user feedback: «عملها
 * غير سهل وسلس ولا يوجد زر انتر»):
 *
 * - a haptic tick on every key, success/error notifications,
 * - the 4th digit AUTO-SUBMITS (no Enter needed for the fast path) AND a
 *   proper CHECK button sits in the keypad's corner for reassurance or a
 *   re-submit — enabled exactly when 4 digits are in,
 * - dots POP as they fill, turn amber while VERIFYING, shake+red on wrong,
 * - keys scale down under the finger (pressed state),
 * - the PBKDF2 verify is ~100-300ms; the dots hide that gap instead of the
 *   whole screen freezing silently. */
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
  const [phase, setPhase] = useState<'idle' | 'verifying' | 'error'>('idle');
  const [lockRemainingMs, setLockRemainingMs] = useState(0);
  /** v6.4 — seconds since the verify started (a live counter so the wait
   * never reads as a dead spinner — the «ولا ينتهي التحقق» report). */
  const [busySeconds, setBusySeconds] = useState(0);
  const locked = lockRemainingMs > 0;
  const busy = phase === 'verifying';
  const shake = useRef(new Animated.Value(0)).current;
  const dotPop = useRef(new Animated.Value(1)).current;

  // Seed + tick the lockout countdown (session state survives re-locks).
  useEffect(() => {
    setLockRemainingMs(pwLockRemainingFromNow(useSettingsStore.getState().appLockPinLockUntil));
    setDigits('');
    setPhase('idle');
  }, []);
  useEffect(() => {
    if (!locked) {
      return undefined;
    }
    const timer = setInterval(() => {
      setLockRemainingMs(pwLockRemainingFromNow(useSettingsStore.getState().appLockPinLockUntil));
    }, 500);
    return () => clearInterval(timer);
  }, [locked]);

  // v6.4 — tick the busy-seconds counter while verifying. (The reset rides
  // a setTimeout(0) hop — the set-state-in-effect rule; same pattern as the
  // cooldown seed below.)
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

  const showError = (message: string) => {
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
      setDigits('');
    }, 650);
  };

  const submit = async (pin: string) => {
    if (busy || phase === 'error') {
      return;
    }
    setPhase('verifying');
    try {
      // v6.2 — the chunked KDF keeps the UI alive while this grinds
      // (the one-shot version froze the app and the unlock «never came»).
      // v6.4 — the WATCHDOG races a 12s ceiling: even a pathologically slow
      // verify recovers the keypad instead of spinning forever.
      const ok = await withVerifyTimeout(
        useSettingsStore.getState().verifyAppLockPin(pin),
      );
      if (ok) {
        useSettingsStore.getState().resetAppLockPinFailures();
        hapticSuccess();
        onUnlocked();
        return;
      }
      const next = useSettingsStore.getState().registerAppLockPinFailure();
      if (next.lockedUntil > 0) {
        setLockRemainingMs(pwLockRemainingFromNow(next.lockedUntil));
      }
      showError(strings.appPinWrong);
    } catch (error) {
      // v6.2 — a failed verify must NEVER strand the screen in 'verifying'
      // (dead keypad, dimmed dots) — recover to a tappable state.
      // v6.4 — a watchdog hit is diagnosable from the log, not silent.
      if (error instanceof VerifyTimeoutError) {
        appendErrorLog({
          message: '[appLock] PIN verify watchdog fired (12s) — UI recovered',
        });
        showError(strings.appPinSlow);
      } else {
        showError(strings.appPinError);
      }
    }
  };

  const pressDigit = (d: string) => {
    if (locked || busy || phase === 'error') {
      return;
    }
    hapticSelect();
    const next = (digits + d).slice(0, 4);
    setDigits(next);
    // Pop the newest dot.
    dotPop.setValue(0.55);
    Animated.spring(dotPop, { toValue: 1, friction: 4, tension: 200, useNativeDriver: true }).start();
    if (next.length === 4) {
      // Small delay so the 4th dot paints before the (slow) PBKDF2 verify.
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
      return '#FF3B5C';
    }
    return i < digits.length ? accent : undefined;
  };

  return (
    <View style={styles.overlay}>
      {/* v6.2 — the premium lock look: the brand gradient glows behind the
          lock chip and bleeds into the black. */}
      <LinearGradient
        colors={['rgba(139,92,246,0.28)', 'rgba(236,72,153,0.16)', 'rgba(7,7,12,0)']}
        style={styles.lockGlow}
      />
      <View style={styles.lockChip}>
        <LinearGradient
          colors={[...brandGradient]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.lockChipInner}>
          <Icon name="lock-closed" size={30} color="#FFFFFF" />
        </View>
      </View>
      <Text style={styles.title}>{strings.appName}</Text>
      <Text style={styles.message}>{strings.appPinEnter}</Text>

      <Animated.View style={[styles.dotsRow, { transform: [{ translateX: shake }, { scale: dotPop }] }]}>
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
        <Text style={styles.errorText}>‏{strings.appPinWrong}</Text>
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
          onPress={() => (canConfirm ? void submit(digits) : hapticSelect())}
          disabled={!canConfirm}
          accessibilityLabel={strings.appPinUnlock}
          accessibilityRole="button"
        >
          <Icon
            name="checkmark"
            size={26}
            color={canConfirm ? '#FFFFFF' : colors.textSecondary}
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
    backgroundColor: '#07070C',
    zIndex: 1000,
    elevation: 1000,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    paddingHorizontal: spacing.xl,
  },
  /** v6.2 — the gradient glow behind the lock chip (top area). */
  lockGlow: {
    position: 'absolute',
    top: -60,
    left: -80,
    right: -80,
    height: 320,
  },
  /** v6.2 — gradient-bordered lock chip. */
  lockChip: {
    width: 74,
    height: 74,
    borderRadius: 24,
    padding: 2.5,
  },
  lockChipInner: {
    flex: 1,
    borderRadius: 22,
    backgroundColor: '#0C0C13',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
    marginTop: -spacing.xs,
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
  // ── v6.2 PIN screen — glass keys ──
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
    color: '#FF6B7F',
  },
  /** v6.1 — the quiet hint under the dots (also carries "checking…"). */
  hintText: {
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    minHeight: 20,
    color: colors.textSecondary,
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: 276,
    justifyContent: 'center',
    gap: spacing.md,
    marginTop: spacing.xs,
    // v6.8.2 — LTR ON PURPOSE: phone keypads read 1-2-3 left-to-right in
    // every locale (the system lock screen included); without the pin the
    // RTL layout mirrors the digits into 3-2-1.
    direction: 'ltr',
  },
  /** v6.2 — GLASS keys: translucent fill, brighter hairline. */
  key: {
    width: 80,
    height: 80,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.055)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.10)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyPressed: {
    backgroundColor: withAlpha('#FFFFFF', 0.16),
    transform: [{ scale: 0.94 }],
  },
  /** v6.1 — the CONFIRM key: accent-filled only when it can fire. */
  keyConfirm: {
    // v6.7 — the ACTIVE confirm key wears the brand violet (the one
    // activation color), matching every switch track and primary CTA.
    backgroundColor: brandViolet,
    borderColor: brandViolet,
  },
  /** v6.1 — the disabled look for the confirm key. */
  keyGhost: {
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderColor: 'rgba(255,255,255,0.06)',
  },
  keyText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 26,
    // v6.8.2 — digits center optically under every family.
    includeFontPadding: false,
  },
});
