import { EXTERNAL_VAULT_DIR_NAME, toFileUri } from '../domain/storageRoot';
import { externalStorageRoot } from './permissions';
import { getExternalRootUri } from './storageSettings';

/**
 * 8.3.1 — ONE answer to «where is the external vault right now?».
 *
 * 8.3.0 answered it in two places with two different rules: the pre-flight fell
 * back to the device's own storage root, while every other reader (the usage
 * scan, the orphan sweeper, the delete path, the key probe) used only the
 * stored setting — and that setting is written when a migration reaches «done».
 * So on a first run, and between «copied everything» and «done», the library
 * rows already pointed at the external folder while the rest of the app
 * believed no such folder existed. In that window `moveWithinPrivate` treated
 * an external blob as a sandbox file and used a plain `move()` across mounts,
 * which is the one operation that can leave a truncated copy with no original.
 *
 * Now: the stored uri wins (it is the folder the user actually migrated into),
 * the device's own storage root is the fallback, and null means «cannot tell».
 */

/** `/storage/emulated/0/.sys_data_01` as a file uri, or '' when unknown. */
export function resolveExternalBase(): string {
  try {
    const root = externalStorageRoot();
    if (!root) {
      return '';
    }
    return toFileUri(`${root}/${EXTERNAL_VAULT_DIR_NAME}`);
  } catch {
    // a build without the native module (Expo Go, an old APK) answers nothing
    return '';
  }
}

/** The stored base, else the one this device resolves to; null when neither. */
export async function currentExternalBase(): Promise<string | null> {
  const stored = await getExternalRootUri().catch(() => null);
  if (stored) {
    return stored;
  }
  const resolved = resolveExternalBase();
  return resolved === '' ? null : resolved;
}
