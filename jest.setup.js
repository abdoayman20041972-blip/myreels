/* Global jest setup: quiet dev warnings + mocks for the v2.1 native modules
 * (expo-local-authentication / expo-crypto / react-native-volume-manager).
 * The mocks are deterministic so unit tests stay hermetic. */
jest.setTimeout(15000);

jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(async () => true),
  isEnrolledAsync: jest.fn(async () => true),
  authenticateAsync: jest.fn(async () => ({ success: true })),
}));

jest.mock('expo-crypto', () => ({
  getRandomBytesAsync: jest.fn(async (n: number) => new Uint8Array(n).fill(7)),
  digestStringAsync: jest.fn(async (_alg: unknown, data: string) => `sha(${data})`),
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

/* v4.0 — reanimated 4.7's real module throws at import time under jest
 * (initializeReanimatedModule -> JSReanimated.setCSSEventHandler). The app
 * only uses runOnJS + useSharedValue from it (the PowerGestureLayer worklets),
 * so this hermetic stub is all the tests need. RNGH wraps its own reanimated
 * require in try/catch and tolerates the stub (setGestureState fallback). */
jest.mock('react-native-reanimated', () => ({
  runOnJS: (fn: unknown) => fn,
  useSharedValue: (init: unknown) => ({ value: init }),
  // RNGH's v3 detector reads Reanimated.default.createAnimatedComponent at
  // module scope; an identity wrapper keeps the native detector usable.
  default: { createAnimatedComponent: (component: unknown) => component },
}));
