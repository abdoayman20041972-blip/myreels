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
