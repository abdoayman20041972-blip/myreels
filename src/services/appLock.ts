import * as LocalAuthentication from 'expo-local-authentication';

/** True while a system biometric prompt is on screen (it triggers AppState
 *  changes the lock gate must ignore). */
export let authBusy = false;

export async function isBiometricAvailable(): Promise<boolean> {
  const [hw, enrolled] = await Promise.all([
    LocalAuthentication.hasHardwareAsync(),
    LocalAuthentication.isEnrolledAsync(),
  ]);
  return hw && enrolled;
}

export async function authenticateUser(
  promptMessage: string,
  cancelLabel: string,
  options?: {
    /**
     * v6.9 — when true, the system's device-credential (PIN/pattern)
     * fallback is DISABLED inside the biometric dialog. Used whenever the
     * biometric is the ADD-ON factor (biometricAlso): the user must prove
     * the fingerprint itself, not walk around it with the device PIN.
     * The biometric-ONLY lock mode keeps the fallback ENABLED (false) so a
     * user whose fingerprints were removed is never locked out of the app.
     */
    disableDeviceFallback?: boolean;
  },
): Promise<boolean> {
  if (authBusy) {
    return false;
  }
  authBusy = true;
  try {
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel,
      // Default stays false: in biometric-only mode the device credential
      // fallback is the anti-lockout escape hatch.
      disableDeviceFallback: options?.disableDeviceFallback ?? false,
    });
    return r.success;
  } catch {
    return false;
  } finally {
    setTimeout(() => {
      authBusy = false;
    }, 600);
  }
}
