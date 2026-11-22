/**
 * v6.9 — the app lock's METHOD MODEL (PURE logic).
 *
 * The lock is redesigned around ONE primary method plus an optional
 * biometric companion:
 *
 *   primary ∈ { pin, password, pattern, biometric }
 *   biometricAlso ∈ { true, false }  — allowed ONLY when primary ≠ biometric
 *                                     AND the device has an enrolled
 *                                     biometric.
 *
 * With that pair, the ONLY combos that exist in the model are: any ONE of
 * the four methods alone, or biometric + one of the three secret methods.
 * "PIN + pattern" and friends are impossible in the data model itself —
 * there is no second-secret slot to fill.
 *
 * Semantics of «بصمة + طريقة»: the gate opens with EITHER factor, never
 * both (effectiveUnlockMethods is the list the gate accepts).
 */

export const LOCK_METHOD_IDS = ['pin', 'password', 'pattern', 'biometric'] as const;
export type LockMethodId = (typeof LOCK_METHOD_IDS)[number];

export function isLockMethodId(value: string | null | undefined): value is LockMethodId {
  return value != null && (LOCK_METHOD_IDS as readonly string[]).includes(value);
}

/** Parses a stored method row; unknown/missing → null (no lock method). */
export function parseLockMethodId(raw: string | null): LockMethodId | null {
  return isLockMethodId(raw) ? raw : null;
}

/** The methods that carry a user-chosen SECRET (biometric has none). */
export function isSecretMethod(method: LockMethodId): boolean {
  return method === 'pin' || method === 'password' || method === 'pattern';
}

type LockConfig = {
  primary: LockMethodId;
  biometricAlso: boolean;
};

/** May `biometricAlso` be offered for this primary on this device? */
export function canAddBiometric(
  primary: LockMethodId,
  biometricAvailable: boolean,
): boolean {
  return primary !== 'biometric' && biometricAvailable;
}

/**
 * THE combo rule: any single method alone is always valid; the biometric
 * companion is valid only beside a SECRET method on a device that has an
 * enrolled biometric. Everything else is rejected.
 */
export function isValidLockCombo(
  primary: LockMethodId,
  biometricAlso: boolean,
  biometricAvailable: boolean,
): boolean {
  if (!biometricAlso) {
    return true;
  }
  return canAddBiometric(primary, biometricAvailable);
}

/** Clamps an arbitrary (primary, also) pair into the nearest legal combo. */
export function normalizeLockCombo(
  primary: LockMethodId,
  biometricAlso: boolean,
  biometricAvailable: boolean,
): LockConfig {
  return {
    primary,
    biometricAlso: isValidLockCombo(primary, biometricAlso, biometricAvailable)
      ? biometricAlso
      : false,
  };
}

/**
 * What the gate accepts (requirement: «بصمة + طريقة» opens with EITHER):
 * the primary, plus biometric when the companion flag is on.
 */
export function effectiveUnlockMethods(config: LockConfig): LockMethodId[] {
  return config.biometricAlso ? [config.primary, 'biometric'] : [config.primary];
}

/**
 * v6.9 — LEGACY MIGRATION (pre-method-model installs):
 *
 *   appLockEnabled + a stored PIN  → pin (+ biometricAlso when the device
 *                                    has an enrolled biometric, else off)
 *   appLockEnabled + no PIN        → biometric (that was the only way the
 *                                    old lock could exist without a PIN)
 *   not enabled                    → null (no method; nothing to migrate)
 *
 * The biometric availability is a PARAMETER so the pure function stays
 * testable — the caller passes the live isBiometricAvailable() result.
 */
export function migrateLegacyAppLock(
  appLockEnabled: boolean,
  hasPin: boolean,
  biometricAvailable: boolean,
): LockConfig | null {
  if (!appLockEnabled) {
    return null;
  }
  if (hasPin) {
    return { primary: 'pin', biometricAlso: biometricAvailable };
  }
  return { primary: 'biometric', biometricAlso: false };
}

/* ── pattern encoding + geometry (PURE; the grid UI draws with it) ─────── */

/** The 3×3 grid's dot count. */
const PATTERN_GRID_SIZE = 3;
export const PATTERN_DOTS = PATTERN_GRID_SIZE * PATTERN_GRID_SIZE;

/** Minimum dots a pattern must link (Android's own floor is 4). */
export const PATTERN_MIN_DOTS = 4;

/**
 * A pattern's canonical string form: the selected dot indices in order,
 * joined by '-' (e.g. "0-4-8"). This is what gets salted + hashed.
 */
export function encodePattern(points: readonly number[]): string {
  return points.join('-');
}

/** Is this a drawable, hashable pattern? (4..9 dots, unique, in range.) */
export function isValidPattern(points: readonly number[]): boolean {
  if (points.length < PATTERN_MIN_DOTS || points.length > PATTERN_DOTS) {
    return false;
  }
  const seen = new Set<number>();
  for (const p of points) {
    if (!Number.isInteger(p) || p < 0 || p >= PATTERN_DOTS) {
      return false;
    }
    if (seen.has(p)) {
      return false;
    }
    seen.add(p);
  }
  return true;
}

/** The center of dot `index` inside a `side`×`side` grid (dp). */
export function patternDotCenter(
  index: number,
  side: number,
): { x: number; y: number } {
  const col = index % PATTERN_GRID_SIZE;
  const row = Math.floor(index / PATTERN_GRID_SIZE);
  const cell = side / PATTERN_GRID_SIZE;
  return { x: (col + 0.5) * cell, y: (row + 0.5) * cell };
}

/** The touch radius around a dot that counts as a hit (dp). */
export function patternHitRadius(side: number): number {
  // v7.0.2 — was 0.55: the hit circles of neighbouring dots OVERLAPPED
  // (1.1 cells across for 1 cell of spacing), so a touch between two dots
  // grabbed whichever had the lower index — «أضغط على ناحية ويرسم في
  // ناحية أخرى». 0.38 keeps every dot's circle on its own.
  return (side / PATTERN_GRID_SIZE) * 0.38;
}

/**
 * The connector line between two grid points: length + rotation (radians).
 * The view is placed with its CENTER at the segment's midpoint and rotated
 * around that center — RN's transform rotation axis.
 */
export function patternSegment(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): { length: number; angleRad: number; midX: number; midY: number } {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const angleRad = Math.atan2(y2 - y1, x2 - x1);
  return { length, angleRad, midX: (x1 + x2) / 2, midY: (y1 + y2) / 2 };
}
