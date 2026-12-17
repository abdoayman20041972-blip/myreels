/**
 * 8.3.0 — «All files access» (MANAGE_EXTERNAL_STORAGE) and destination-volume
 * free space, from modules/my-storage-access.
 *
 * The native module is resolved LAZILY, inside a try/catch. Two reasons:
 *  - a build without it (Expo Go, an APK made before 8.3.0) must degrade to
 *    "no access" instead of crashing a screen, and
 *  - `expo-modules-core` reads `Platform` at import time, which some test
 *    harnesses replace with a partial stub; importing it eagerly from a service
 *    that many modules reach would take those tests down with it.
 */
type Native = {
  hasAllFilesAccess(): boolean;
  openAllFilesAccessSettings(): boolean;
  getExternalStorageRoot(): string;
  getFreeBytesAtPath(path: string): number;
};

let cached: Native | null | undefined;

/** The native module, or null when this build does not carry it. */
export function storageAccessNative(): Native | null {
  if (cached !== undefined) {
    return cached;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const core = require('expo-modules-core') as {
      requireOptionalNativeModule: <T>(name: string) => T | null;
    };
    cached = core.requireOptionalNativeModule<Native>('MyStorageAccess');
  } catch {
    cached = null;
  }
  return cached;
}

/** Test hook: forget the resolved module. */
export function resetStorageAccessForTests(): void {
  cached = undefined;
}
