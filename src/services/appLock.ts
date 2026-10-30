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
): Promise<boolean> {
  if (authBusy) {
    return false;
  }
  authBusy = true;
  try {
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel,
      // Allow the screen PIN/pattern fallback so the user is never locked out.
      disableDeviceFallback: false,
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
