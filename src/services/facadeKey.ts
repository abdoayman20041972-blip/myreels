import * as Crypto from 'expo-crypto';
import { openDatabase } from '../data/db';
import { getSetting, setSetting, SETTINGS_KEYS } from '../data/settingsRepo';
import { DEFAULT_FACADE_KEY, facadeKeyShape, type FacadeKeyShape } from '../domain/facadeKeyRules';
import { withVerifyTimeout } from '../domain/verifyWatchdog';
import { useSettingsStore } from '../state/settingsStore';
import { evaluatePasswordUnlock } from './decoyUnlock';

/**
 * The facade entry key. Stored as a salted SHA-256 row ("fk1$salt$digest"),
 * never as plain text; no row means the default 123. The key alone opens
 * nothing (the real secret or the hidden long press is still needed), so a
 * fast hash is enough here.
 */
const PREFIX = 'fk1$';

let cache: string | null | undefined; // undefined = not loaded; null = default

async function loadRow(): Promise<string | null> {
  if (cache !== undefined) {
    return cache;
  }
  try {
    const db = await openDatabase();
    const raw = await getSetting(db, SETTINGS_KEYS.facadeKey);
    cache = raw && raw.startsWith(PREFIX) ? raw : null;
  } catch {
    cache = null;
  }
  return cache;
}

async function digest(salt: string, text: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${text}`);
}

/** True when `text` is the current facade key (trimmed). */
export async function isFacadeKey(text: string): Promise<boolean> {
  const t = text.trim();
  const row = await loadRow();
  if (row == null) {
    return t === DEFAULT_FACADE_KEY;
  }
  const parts = row.split('$'); // ['fk1', salt, digest]
  if (parts.length !== 3 || !/^[0-9]+$/.test(t)) {
    return false;
  }
  return (await digest(parts[1], t)) === parts[2];
}

export type SetKeyResult = FacadeKeyShape | 'secret' | 'error';

/** Validates and saves a new key. 'secret' = it equals the lock password (or
 *  the decoy one), which must never double as the key. */
export async function setFacadeKey(candidate: string): Promise<SetKeyResult> {
  const shape = facadeKeyShape(candidate);
  if (shape !== 'ok') {
    return shape;
  }
  const t = candidate.trim();
  try {
    const settings = useSettingsStore.getState();
    if (settings.appLockMethod === 'password') {
      const decision = await evaluatePasswordUnlock(
        t,
        settings.verifyAppLockPassword,
        withVerifyTimeout,
      );
      if (decision !== 'fail') {
        return 'secret';
      }
    }
    const saltBytes = await Crypto.getRandomBytesAsync(16);
    const salt = Array.from(saltBytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const row = `${PREFIX}${salt}$${await digest(salt, t)}`;
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.facadeKey, row);
    cache = row;
    return 'ok';
  } catch {
    return 'error';
  }
}

/** Back to the default 123. */
export async function resetFacadeKey(): Promise<boolean> {
  try {
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.facadeKey, '');
    cache = null;
    return true;
  } catch {
    return false;
  }
}

/** Whether a custom key is set (for the settings row). */
export async function hasCustomFacadeKey(): Promise<boolean> {
  return (await loadRow()) != null;
}

/** Test seam: forget the cached row. */
export function resetFacadeKeyCache(): void {
  cache = undefined;
}
