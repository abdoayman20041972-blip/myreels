/**
 * v6.9 — the app-lock METHOD MODEL (pure logic).
 *
 * The invariant under test: the ONLY legal combos are any ONE method alone
 * or biometric + one of the three secret methods — everything else (a
 * second secret, biometric beside biometric, biometric without hardware)
 * is rejected by the model itself, not by UI discipline.
 */
import {
  LOCK_METHOD_IDS,
  PATTERN_DOTS,
  PATTERN_MIN_DOTS,
  canAddBiometric,
  effectiveUnlockMethods,
  encodePattern,
  isLockMethodId,
  isSecretMethod,
  isValidLockCombo,
  isValidPattern,
  migrateLegacyAppLock,
  normalizeLockCombo,
  parseLockMethodId,
  patternDotCenter,
  patternHitRadius,
  patternSegment,
} from '../domain/lockMethods';

describe('method ids (v6.9)', () => {
  it('offers exactly the four methods', () => {
    expect(LOCK_METHOD_IDS).toEqual(['pin', 'password', 'pattern', 'biometric']);
    for (const id of LOCK_METHOD_IDS) {
      expect(isLockMethodId(id)).toBe(true);
    }
    expect(isLockMethodId('faceid')).toBe(false);
    expect(isLockMethodId(null)).toBe(false);
    expect(isLockMethodId('')).toBe(false);
  });

  it('parses stored rows; unknown/corrupt → null (no method)', () => {
    expect(parseLockMethodId('pin')).toBe('pin');
    expect(parseLockMethodId('pattern')).toBe('pattern');
    expect(parseLockMethodId('swipe')).toBeNull();
    expect(parseLockMethodId(null)).toBeNull();
  });

  it('only pin/password/pattern carry a secret', () => {
    expect(isSecretMethod('pin')).toBe(true);
    expect(isSecretMethod('password')).toBe(true);
    expect(isSecretMethod('pattern')).toBe(true);
    expect(isSecretMethod('biometric')).toBe(false);
  });
});

describe('the combo rule (v6.9)', () => {
  it('every single method ALONE is legal on every device', () => {
    for (const m of LOCK_METHOD_IDS) {
      expect(isValidLockCombo(m, false, true)).toBe(true);
      expect(isValidLockCombo(m, false, false)).toBe(true);
    }
  });

  it('biometric + any SECRET method is legal when the device has one', () => {
    expect(isValidLockCombo('pin', true, true)).toBe(true);
    expect(isValidLockCombo('password', true, true)).toBe(true);
    expect(isValidLockCombo('pattern', true, true)).toBe(true);
  });

  it('the biometric companion is illegal beside biometric itself', () => {
    expect(isValidLockCombo('biometric', true, true)).toBe(false);
    expect(canAddBiometric('biometric', true)).toBe(false);
  });

  it('the biometric companion is illegal without device biometrics', () => {
    expect(isValidLockCombo('pin', true, false)).toBe(false);
    expect(isValidLockCombo('password', true, false)).toBe(false);
    expect(isValidLockCombo('pattern', true, false)).toBe(false);
    expect(canAddBiometric('pin', false)).toBe(false);
  });

  it('there is no second-secret slot: the model expresses only 8 legal states', () => {
    // 4 singles + 3 biometric-combos (biometric+biometric is impossible) = 7.
    const legal: string[] = [];
    for (const m of LOCK_METHOD_IDS) {
      for (const also of [false, true]) {
        for (const dev of [true, false]) {
          if (isValidLockCombo(m, also, dev)) {
            legal.push(`${m}+${also ? 'bio' : 'solo'}@${dev ? 'hw' : 'nohw'}`);
          }
        }
      }
    }
    expect(legal).toEqual([
      'pin+solo@hw',
      'pin+solo@nohw',
      'pin+bio@hw',
      'password+solo@hw',
      'password+solo@nohw',
      'password+bio@hw',
      'pattern+solo@hw',
      'pattern+solo@nohw',
      'pattern+bio@hw',
      'biometric+solo@hw',
      'biometric+solo@nohw',
    ]);
  });

  it('normalizeLockCombo clamps an illegal pair into the nearest legal one', () => {
    expect(normalizeLockCombo('biometric', true, true)).toEqual({
      primary: 'biometric',
      biometricAlso: false,
    });
    expect(normalizeLockCombo('pin', true, false)).toEqual({
      primary: 'pin',
      biometricAlso: false,
    });
    expect(normalizeLockCombo('pin', true, true)).toEqual({
      primary: 'pin',
      biometricAlso: true,
    });
    expect(normalizeLockCombo('password', false, false)).toEqual({
      primary: 'password',
      biometricAlso: false,
    });
  });
});

describe('unlock semantics (v6.9)', () => {
  it('«بصمة + طريقة» opens with EITHER — never requires both', () => {
    expect(effectiveUnlockMethods({ primary: 'pin', biometricAlso: true })).toEqual([
      'pin',
      'biometric',
    ]);
    expect(effectiveUnlockMethods({ primary: 'pattern', biometricAlso: true })).toEqual([
      'pattern',
      'biometric',
    ]);
  });

  it('a solo method unlocks alone', () => {
    expect(effectiveUnlockMethods({ primary: 'password', biometricAlso: false })).toEqual([
      'password',
    ]);
    expect(effectiveUnlockMethods({ primary: 'biometric', biometricAlso: false })).toEqual([
      'biometric',
    ]);
  });
});

describe('legacy migration (v6.9)', () => {
  it('enabled + stored PIN → PIN, with the companion only on biometric devices', () => {
    expect(migrateLegacyAppLock(true, true, true)).toEqual({
      primary: 'pin',
      biometricAlso: true,
    });
    expect(migrateLegacyAppLock(true, true, false)).toEqual({
      primary: 'pin',
      biometricAlso: false,
    });
  });

  it('enabled without a PIN → biometric (that was the only legacy path)', () => {
    expect(migrateLegacyAppLock(true, false, true)).toEqual({
      primary: 'biometric',
      biometricAlso: false,
    });
    expect(migrateLegacyAppLock(true, false, false)).toEqual({
      primary: 'biometric',
      biometricAlso: false,
    });
  });

  it('a disabled lock migrates to nothing', () => {
    expect(migrateLegacyAppLock(false, true, true)).toBeNull();
    expect(migrateLegacyAppLock(false, false, false)).toBeNull();
  });
});

describe('pattern encoding + validation (v6.9)', () => {
  it('encodes the dot order into the canonical dash form', () => {
    expect(encodePattern([0, 4, 8])).toBe('0-4-8');
    expect(encodePattern([2, 4, 3, 0])).toBe('2-4-3-0');
    expect(encodePattern([])).toBe('');
  });

  it('a valid pattern links 4..9 unique dots in range', () => {
    expect(isValidPattern([0, 1, 2, 5])).toBe(true);
    expect(isValidPattern([8, 4, 0, 2, 6])).toBe(true);
    expect(isValidPattern([0, 1, 2, 3, 4, 5, 6, 7, 8])).toBe(true); // all 9
  });

  it('too few, repeated, or out-of-range dots are invalid', () => {
    expect(isValidPattern([0, 4, 8])).toBe(false); // 3 dots < 4
    expect(isValidPattern([0, 0, 4, 8])).toBe(false); // repeat
    expect(isValidPattern([0, 4, 8, 9])).toBe(false); // out of range
    expect(isValidPattern([-1, 4, 8, 2])).toBe(false); // negative
    expect(isValidPattern([0.5, 4, 8, 2])).toBe(false); // non-integer
    expect(isValidPattern([0, 1, 2, 3, 4, 5, 6, 7, 8, 4])).toBe(false); // 10 > 9 dots
    expect(PATTERN_MIN_DOTS).toBe(4);
    expect(PATTERN_DOTS).toBe(9);
  });
});

describe('pattern geometry (v6.9)', () => {
  it('dot centers sit at the cell centers of the 3×3 grid', () => {
    expect(patternDotCenter(0, 300)).toEqual({ x: 50, y: 50 });
    expect(patternDotCenter(4, 300)).toEqual({ x: 150, y: 150 });
    expect(patternDotCenter(8, 300)).toEqual({ x: 250, y: 250 });
    expect(patternDotCenter(5, 300)).toEqual({ x: 250, y: 150 });
  });

  it('the hit radius is ~55% of a cell', () => {
    expect(patternHitRadius(300)).toBeCloseTo(38, 5);
    expect(patternHitRadius(270)).toBeCloseTo(34.2, 5);
  });

  it('horizontal segment: full width, zero angle, midpoint centered', () => {
    const seg = patternSegment(0, 0, 100, 0);
    expect(seg.length).toBe(100);
    expect(seg.angleRad).toBe(0);
    expect(seg.midX).toBe(50);
    expect(seg.midY).toBe(0);
  });

  it('vertical segment: 90°, vertical midpoint', () => {
    const seg = patternSegment(10, 20, 10, 80);
    expect(seg.length).toBeCloseTo(60);
    expect(seg.angleRad).toBeCloseTo(Math.PI / 2);
    expect(seg.midX).toBe(10);
    expect(seg.midY).toBe(50);
  });

  it('diagonal segment: 45° across the unit square', () => {
    const seg = patternSegment(0, 0, 100, 100);
    expect(seg.length).toBeCloseTo(Math.SQRT2 * 100);
    expect(seg.angleRad).toBeCloseTo(Math.PI / 4);
    expect(seg.midX).toBe(50);
    expect(seg.midY).toBe(50);
  });
});
