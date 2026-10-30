import { useCallback, useState, type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { PasswordPrompt } from './PasswordPrompt';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { authenticateUser, isBiometricAvailable } from '@/services/appLock';
import { strings } from '@/ui/strings.ar';

/**
 * v2.1 — entry point for the hidden folder. Handles the access gate:
 * no password / already unlocked this session -> push /hidden; otherwise
 * verify first, then unlock the session and push.
 *
 * v2.2 — the fingerprint comes FIRST when the setting allows it: the system
 * biometric sheet (with the device PIN fallback inside it) unlocks the
 * folder, and the password prompt remains the fallback when biometrics are
 * unavailable, not enrolled, or the attempt fails/cancelled.
 */
export function useHiddenAccess(): { openHidden: () => void; prompt: ReactNode } {
  const router = useRouter();
  const [asking, setAsking] = useState(false);

  const openHidden = useCallback(() => {
    const s = useSettingsStore.getState();
    if (s.hiddenPwHash == null || useUiStore.getState().hiddenUnlocked) {
      router.push('/hidden');
      return;
    }
    void (async () => {
      if (s.hiddenBiometricUnlock && (await isBiometricAvailable())) {
        const ok = await authenticateUser(strings.hiddenUnlockPrompt, strings.cancel);
        if (ok) {
          useUiStore.getState().setHiddenUnlocked(true);
          router.push('/hidden');
          return;
        }
      }
      // Biometrics unavailable / failed / cancelled -> password fallback.
      setAsking(true);
    })();
  }, [router]);

  const prompt = (
    <PasswordPrompt
      visible={asking}
      mode="verify"
      onClose={() => setAsking(false)}
      onDone={(ok) => {
        setAsking(false);
        if (ok) {
          useUiStore.getState().setHiddenUnlocked(true);
          router.push('/hidden');
        }
      }}
    />
  );

  return { openHidden, prompt };
}
