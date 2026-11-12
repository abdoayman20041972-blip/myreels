import { useEffect, useRef } from 'react';
import { AppState, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { isLockSuppressed, shouldLockOnResume } from '@/domain/lockLogic';
import { useLockStore } from '@/state/lockStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { authenticateUser, authBusy } from '@/services/appLock';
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
 * - AppState: on background store the timestamp + relock the hidden-folder
 *   session; on active re-lock per the timeout policy (ignoring events while
 *   a system auth prompt is on screen).
 * - v2.3.2: a link download in flight SUPPRESSES re-locking — link downloads
 *   mean hopping out to copy the URL and straight back, and a fingerprint
 *   prompt on every hop was the complaint.
 * - v3.0: a SYSTEM dialog in flight (bulk delete/export confirm on Android
 *   13+) suppresses re-locking too, plus a 2.5s grace window after it closes
 *   — the fingerprint is ONLY for app entry and hidden-folder entry, never
 *   for a move/delete the user just confirmed.
 * - Hardware back is swallowed while locked.
 */
export function AppLockGate(): React.JSX.Element | null {
  const locked = useLockStore((s) => s.locked);
  const appLockEnabled = useSettingsStore((s) => s.appLockEnabled);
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
          !ui.downloadActive &&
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

  // Auto-prompt when the lock engages.
  useEffect(() => {
    if (locked && appLockEnabled) {
      runPrompt();
    }
  }, [locked, appLockEnabled]);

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

  return (
    <View style={styles.overlay}>
      <Icon name="lock-closed" size={56} color={accent} />
      <Text style={styles.title}>{strings.appName}</Text>
      <Text style={styles.message}>{strings.lockedTitle}</Text>
      <Pressable
        style={[styles.button, { backgroundColor: withAlpha(accent, 0.18), borderColor: accent }]}
        onPress={runPrompt}
        accessibilityLabel={strings.unlockWithFingerprint}
      >
        <Icon name="finger-print" size={22} color={accent} />
        <Text style={[styles.buttonText, { color: accent }]}>{strings.unlockWithFingerprint}</Text>
      </Pressable>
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
});
