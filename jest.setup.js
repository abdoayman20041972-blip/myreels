/* Global jest setup: quiet dev warnings + mocks for the v2.1 native modules
 * (expo-local-authentication / expo-crypto / react-native-volume-manager).
 * The mocks are deterministic so unit tests stay hermetic. */
jest.setTimeout(15000);

jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(async () => true),
  isEnrolledAsync: jest.fn(async () => true),
  authenticateAsync: jest.fn(async () => ({ success: true })),
}));

// 'mock'-prefixed so jest allows the factory to reference it. Audit F-06:
// the old fill-byte generator cycled every 200 calls — any test sealing
// more than ~200 payloads (e.g. the GCM nonce-uniqueness proof) silently
// reused nonces. This deterministic LCG advances PER BYTE from one shared
// stream, so every getRandomBytes call yields fresh, distinct bytes for
// billions of calls while tests stay hermetic/reproducible.
let mockRngState = 0x9e3779b9;
function mockRngBytes(n) {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    mockRngState = (Math.imul(mockRngState, 1664525) + 1013904223) >>> 0;
    out[i] = (mockRngState >>> 23) & 0xff;
  }
  return out;
}
jest.mock('expo-crypto', () => ({
  getRandomBytes: jest.fn((n) => mockRngBytes(n)),
  getRandomBytesAsync: jest.fn(async (n) => mockRngBytes(n)),
  // Phase-3 fix: the digest mock used to return the literal string
  // `sha(<input>)`, so PIN/password tests validated the app's hashing against
  // a fake digest (a real device-side hash bug would ship green). It now runs
  // a REAL SHA-256 via node:crypto — still hermetic and deterministic, but the
  // pin1$/pin2$/legacy rows in tests are byte-identical to what a device
  // stores.
  digestStringAsync: jest.fn(async (_alg, data) =>
    require('crypto').createHash('sha256').update(data, 'utf8').digest('hex'),
  ),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));

jest.mock('react-native-volume-manager', () => ({
  VolumeManager: {
    getVolume: jest.fn(async () => ({ volume: 0.5 })),
    addVolumeListener: jest.fn(() => ({ remove: jest.fn() })),
    setVolume: jest.fn(async () => {}),
  },
}));

jest.mock('expo-brightness', () => ({
  getBrightnessAsync: jest.fn(async () => 0.5),
  getSystemBrightnessAsync: jest.fn(async () => 0.5),
  setBrightnessAsync: jest.fn(async () => {}),
}));

jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));

/* v4.0 — reanimated 4.7's real module throws at import time under jest
 * (initializeReanimatedModule -> JSReanimated.setCSSEventHandler). The app
 * only uses runOnJS + useSharedValue from it (the PowerGestureLayer worklets),
 * so this hermetic stub is all the tests need. RNGH wraps its own reanimated
 * require in try/catch and tolerates the stub (setGestureState fallback).
 * v6.10.x (المرحلة 6) — withSpring/useAnimatedStyle joined the stub so the
 * vault PhotoPager can render in component tests (they are identity/pass-
 * through; nothing asserts on animation values). */
jest.mock('react-native-reanimated', () => ({
  runOnJS: (fn) => fn,
  useSharedValue: (init) => ({ value: init }),
  withSpring: (toValue) => toValue,
  withTiming: (toValue) => toValue,
  useAnimatedStyle: (fn) => fn(),
  // RNGH's v3 detector reads Reanimated.default.createAnimatedComponent at
  // module scope; an identity wrapper keeps the native detector usable.
  default: { createAnimatedComponent: (component) => component },
}));

/* v4.2 — super-security native modules: hermetic stubs (the real crypto
 * logic is covered by the domain tests against @noble/*, which are pure JS
 * and run natively in jest). */
jest.mock('expo-secure-store', () => {
  // Only the vault master key is stateful (its creation now reads back what it
  // wrote); every other alias keeps the old "always empty" behaviour.
  const vaultKeys = new Map();
  const keep = (k) => String(k).startsWith('myreels.vault.');
  return {
    setItemAsync: jest.fn(async (k, v) => {
      if (keep(k)) {
        vaultKeys.set(k, v);
      }
    }),
    getItemAsync: jest.fn(async (k) => (keep(k) ? (vaultKeys.get(k) ?? null) : null)),
    deleteItemAsync: jest.fn(async (k) => {
      vaultKeys.delete(k);
    }),
  };
});

// 8.0.0 — "does anything encrypted exist?" (guards master-key creation).
// Default for tests: nothing does (true first use). The key tests override it.
jest.mock('./src/services/encryptedDataProbe', () => ({
  encryptedDataMayExist: jest.fn(async () => false),
}));

// 8.0.0 — password rows use a device-measured round count; tests pin it to the
// long-standing 20k (the kdfCost / kdfPolicy tests use the real module).
jest.mock('./src/services/kdfCost', () => ({
  desiredIterations: jest.fn(async () => 20000),
  resetKdfCostForTests: jest.fn(),
}));

jest.mock('expo-screen-capture', () => ({
  preventScreenCaptureAsync: jest.fn(async () => undefined),
  allowScreenCaptureAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: jest.fn(async (uri) => ({ uri, width: 480, height: 640 })),
  SaveFormat: { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' },
}));
