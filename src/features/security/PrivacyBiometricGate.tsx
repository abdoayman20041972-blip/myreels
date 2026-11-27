import { useCallback, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { authenticateUser, isBiometricAvailable } from '@/services/appLock';
import {
  clearPrivacyUnlock,
  markPrivacyUnlocked,
  privacyUnlocked,
} from '@/domain/privacyGate';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, spacing } from '@/ui/theme';

type GateState = 'checking' | 'ok' | 'blocked' | 'failed';

/**
 * The whole Lock and Privacy tab sits behind a fresh fingerprint (no device
 * PIN fallback, no password). No enrolled biometrics = blocked with a clear
 * message (never an open door). Going to the background clears the pass.
 */
export function PrivacyBiometricGate({ children }: PropsWithChildren): React.JSX.Element {
  const [state, setState] = useState<GateState>(() =>
    privacyUnlocked(Date.now()) ? 'ok' : 'checking',
  );
  const runId = useRef(0);

  const run = useCallback(async () => {
    const id = ++runId.current;
    setState('checking');
    let next: GateState;
    try {
      if (!(await isBiometricAvailable())) {
        next = 'blocked';
      } else {
        const ok = await authenticateUser(strings.privacyGatePrompt, strings.cancel, {
          disableDeviceFallback: true,
        });
        next = ok ? 'ok' : 'failed';
      }
    } catch {
      next = 'failed';
    }
    if (id !== runId.current) {
      return;
    }
    if (next === 'ok') {
      markPrivacyUnlocked(Date.now());
    }
    setState(next);
  }, []);

  useEffect(() => {
    if (!privacyUnlocked(Date.now())) {
      void run();
    }
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') {
        clearPrivacyUnlock();
        setState((cur) => (cur === 'ok' ? 'failed' : cur));
      }
    });
    return () => {
      runId.current += 1;
      sub.remove();
    };
  }, [run]);

  if (state === 'ok') {
    return <>{children}</>;
  }
  return (
    <View style={styles.box} testID="privacy-gate">
      {state === 'checking' ? (
        <Text style={styles.body}>{strings.privacyGateChecking}</Text>
      ) : state === 'blocked' ? (
        <>
          <Text style={styles.title}>{strings.privacyGateBlockedTitle}</Text>
          <Text style={styles.body}>{strings.privacyGateBlockedBody}</Text>
        </>
      ) : (
        <>
          <Text style={styles.body}>{strings.privacyGateFailed}</Text>
          <Pressable onPress={() => void run()} style={styles.btn} testID="privacy-gate-retry">
            <Text style={styles.btnText}>{strings.privacyGateRetry}</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', gap: spacing.md, padding: spacing.xl },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: fontSizes.lg, textAlign: 'center' },
  body: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.md, textAlign: 'center' },
  btn: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  btnText: { color: colors.text, fontFamily: fonts.bold, fontSize: fontSizes.md },
});
