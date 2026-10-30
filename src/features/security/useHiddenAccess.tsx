import { useCallback, useState, type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { PasswordPrompt } from './PasswordPrompt';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';

/**
 * v2.1 — entry point for the hidden folder. Handles the password gate:
 * no password / already unlocked this session -> push /hidden; otherwise
 * verify first, then unlock the session and push.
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
    setAsking(true);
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
