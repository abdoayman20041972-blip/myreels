import { openDatabase } from '../data/db';
import { SETTINGS_KEYS, deleteSetting, getSetting, setSetting } from '../data/settingsRepo';
import {
  checkDecoySecret,
  checkDecoySetup,
  type DecoyKind,
  type DecoySecretCheck,
  type DecoySetupCheck,
} from '../domain/decoy';
import { getPepper, hashAppPinAsync, PepperUnavailableError, verifyAppPinAsync } from './appPin';
import {
  hashPasswordRow,
  hashPasswordRowAt,
  rowInfo,
  upgradeRowInBackground,
  verifyPasswordRow,
  withPasswordRowLock,
} from './passwordRows';

/**
 * Prompt 5 — storage of the decoy secret (PIN, pattern or password). Same row
 * formats and the same Keystore pepper as the real secret of that method:
 * PIN and pattern use the pin1$/pin2$ rows, password the salted PBKDF2 rows.
 * One decoy at a time, tagged with its kind; it only counts while the lock
 * uses that same method.
 */

async function readRow(): Promise<{ salt: string; hash: string; kind: DecoyKind } | null> {
  const db = await openDatabase();
  const salt = await getSetting(db, SETTINGS_KEYS.decoyPinSalt);
  const hash = await getSetting(db, SETTINGS_KEYS.decoyPinHash);
  if (!salt || !hash) {
    return null;
  }
  const raw = await getSetting(db, SETTINGS_KEYS.decoyKind);
  const kind: DecoyKind = raw === 'password' || raw === 'pattern' ? raw : 'pin';
  return { salt, hash, kind };
}

/** The kind of the stored decoy, or null when none is set. */
export async function getDecoyKind(): Promise<DecoyKind | null> {
  return (await readRow())?.kind ?? null;
}

export async function hasDecoyPin(): Promise<boolean> {
  return (await readRow()) != null;
}

/** True when `secret` matches the stored decoy of this kind (false otherwise). */
export async function verifyDecoySecret(kind: DecoyKind, secret: string): Promise<boolean> {
  const row = await readRow();
  if (!row || row.kind !== kind) {
    return false;
  }
  if (kind === 'password') {
    const shape = await realPasswordShape();
    const r = await verifyPasswordRow(secret.trim(), row.salt, row.hash, {
      followRounds: shape?.rounds,
    });
    if (r.ok) {
      void upgradeRowInBackground(r, secret.trim(), row.salt, row.hash, {
        key: SETTINGS_KEYS.decoyPinHash,
        current: async () => (await readRow())?.hash ?? null,
        apply: () => undefined, // the decoy row is read from the DB each time
      });
    }
    return r.ok;
  }
  const result = await verifyAppPinAsync(secret.trim(), row.salt, row.hash);
  if (result.ok && result.upgrade) {
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.decoyPinSalt, result.upgrade.salt);
    await setSetting(db, SETTINGS_KEYS.decoyPinHash, result.upgrade.hash);
  }
  return result.ok;
}

type DummyRow = { salt: string; hash: string };
const dummyRows = new Map<string, Promise<DummyRow>>();

/**
 * The cost of the REAL app-lock password row (rounds and whether it is
 * pepper-bound). A decoy password row and the dummy work both copy it, so an
 * unlock takes the same time with and without a decoy (a different count
 * would reveal whether a decoy exists). Null when the real row is legacy or
 * missing: then this phone's current count is used.
 */
async function realPasswordShape(): Promise<{ rounds: number; pepperBound: boolean } | null> {
  try {
    const db = await openDatabase();
    const hash = await getSetting(db, SETTINGS_KEYS.appLockPasswordHash);
    const info = hash ? rowInfo(hash) : null;
    return info ? { rounds: info.rounds, pepperBound: info.kind === 'v3' } : null;
  } catch {
    return null;
  }
}

async function passwordRowLikeReal(secret: string): Promise<DummyRow> {
  const shape = await realPasswordShape();
  if (!shape) {
    return hashPasswordRow(secret);
  }
  if (shape.pepperBound && !(await getPepper())) {
    // The real row cannot be checked without the pepper either: a weaker
    // (unbound) decoy or dummy row would behave differently. Same error.
    throw new PepperUnavailableError();
  }
  return hashPasswordRowAt(secret, shape.rounds, shape.pepperBound);
}

async function dummyRow(kind: DecoyKind): Promise<DummyRow> {
  let id: string = kind;
  if (kind === 'password') {
    const shape = await realPasswordShape();
    id = `password:${shape ? `${shape.rounds}:${shape.pepperBound}` : 'default'}`;
  }
  let row = dummyRows.get(id);
  if (!row) {
    row =
      kind === 'password' ? passwordRowLikeReal('dummy-password-work') : hashAppPinAsync('0000');
    dummyRows.set(id, row);
    row.catch(() => dummyRows.delete(id));
  }
  return row;
}

/** Builds the throwaway rows once (the lock screen calls this when it shows). */
export async function warmDecoyDummies(): Promise<void> {
  await Promise.all([dummyRow('pin'), dummyRow('pattern'), dummyRow('password')]);
}

export function resetDecoyDummiesForTests(): void {
  dummyRows.clear();
}

/**
 * Work of the same cost as a decoy verify of this kind, against a cached
 * throwaway row: exactly ONE verify (the row is hashed once and reused), so a
 * wrong/real attempt costs the same with or without a decoy configured.
 */
export async function dummyDecoyWork(kind: DecoyKind, secret: string): Promise<void> {
  const { salt, hash } = await dummyRow(kind);
  if (kind === 'password') {
    await verifyPasswordRow(secret.trim(), salt, hash);
    return;
  }
  await verifyAppPinAsync(secret.trim(), salt, hash);
}

/** True when `pin` matches the stored decoy PIN (false when none is set). */
export async function verifyDecoyPin(pin: string): Promise<boolean> {
  return verifyDecoySecret('pin', pin);
}

/**
 * Saves a decoy secret after the setup rules pass. `verifyReal` checks the
 * secret against the REAL one of the same method (equal → refused).
 */
export async function setDecoySecret(
  kind: DecoyKind,
  secret: string,
  ctx: { lockMethod: string | null; verifyReal: (secret: string) => Promise<boolean> },
): Promise<DecoySecretCheck> {
  const trimmed = secret.trim();
  const matches = ctx.lockMethod === kind;
  const equalsReal = matches && trimmed.length > 0 ? await ctx.verifyReal(trimmed) : false;
  const check = checkDecoySecret({ kind, secret: trimmed, lockMethod: ctx.lockMethod, equalsReal });
  if (check !== 'ok') {
    return check;
  }
  const { salt, hash } =
    kind === 'password' ? await passwordRowLikeReal(trimmed) : await hashAppPinAsync(trimmed);
  await withPasswordRowLock(async () => {
    const db = await openDatabase();
    await setSetting(db, SETTINGS_KEYS.decoyPinSalt, salt);
    await setSetting(db, SETTINGS_KEYS.decoyPinHash, hash);
    await setSetting(db, SETTINGS_KEYS.decoyKind, kind);
  });
  return 'ok';
}

/**
 * Saves a decoy PIN after the setup rules pass. `verifyRealPin` is the real
 * PIN verifier (so a decoy equal to the real PIN is refused).
 */
export async function setDecoyPin(
  pin: string,
  ctx: { lockMethod: string | null; verifyRealPin: (pin: string) => Promise<boolean> },
): Promise<DecoySetupCheck> {
  const trimmed = pin.trim();
  const equalsReal = /^\d{4}$/.test(trimmed) ? await ctx.verifyRealPin(trimmed) : false;
  const check = checkDecoySetup({
    pin: trimmed,
    lockMethod: ctx.lockMethod,
    equalsRealPin: equalsReal,
  });
  if (check !== 'ok') {
    return check;
  }
  const res = await setDecoySecret('pin', trimmed, {
    lockMethod: ctx.lockMethod,
    verifyReal: ctx.verifyRealPin,
  });
  return res === 'ok' ? 'ok' : 'bad-format';
}

export async function clearDecoyPin(): Promise<void> {
  await withPasswordRowLock(async () => {
    const db = await openDatabase();
    await deleteSetting(db, SETTINGS_KEYS.decoyPinSalt);
    await deleteSetting(db, SETTINGS_KEYS.decoyPinHash);
    await deleteSetting(db, SETTINGS_KEYS.decoyKind);
  });
}
