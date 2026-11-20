import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { VaultScreen } from '../features/vault/VaultScreen';
import { useVaultStore } from '../state/vaultStore';
import { strings } from '../ui/strings.ar';
import type { VaultEntry } from '../services/mediaVault';

/**
 * H-04 (تقرير المرحلة 6) — the viewer's decrypted display cache is wiped
 * when the viewer CLOSES and when the vault screen unmounts. The wipe
 * itself (purgeViewerDisplayCache) is unit-tested in vaultDisplayCache;
 * these tests pin the WIRING: closeViewer and the unmount cleanup must
 * actually call it.
 */

const mockPurgeViewerDisplayCache = jest.fn();

jest.mock('@/services/vaultCrypto', () => ({
  decryptToDataUri: jest.fn(async (uri: string) => uri),
  decryptToDisplayUri: jest.fn(async (uri: string) => `${uri}.display`),
  migrateVaultToEncrypted: jest.fn(async () => ({ encrypted: 0, failed: 0, skipped: 0 })),
  purgeViewerDisplayCache: (...args: unknown[]) => mockPurgeViewerDisplayCache(...args),
  thumbUriFor: jest.fn((uri: string) => uri),
}));

jest.mock('@/services/mediaVault', () => ({
  deleteVaultEntry: jest.fn(() => true),
  exportVaultEntryToGallery: jest.fn(async () => true),
  importDocumentsToVault: jest.fn(async () => ({
    imported: 0,
    failed: 0,
    denied: false,
    originalsKept: 0,
  })),
  importPhotosToVault: jest.fn(async () => ({
    imported: 0,
    failed: 0,
    denied: false,
    originalsKept: 0,
  })),
  shareVaultEntry: jest.fn(async () => true),
  listVaultEntries: jest.fn(() => []),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  useFocusEffect: (_effect: unknown) => {},
}));

jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual('react-native-gesture-handler');
  return {
    ...actual,
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  };
});

// PhotoPager renders reanimated's Animated.View — the minimal global stub
// (jest.setup.js) has no animated host components, so this file uses a
// fuller local one. `require('react-native')` inside the factory resolves
// to the same jest-expo-provided RN every other test imports.
jest.mock('react-native-reanimated', () => {
  const RN = require('react-native') as typeof import('react-native');
  return {
    // Without __esModule the default import would alias the whole module
    // object and Animated.View would stay undefined (PhotoPager crash).
    __esModule: true,
    runOnJS: (fn: unknown) => fn,
    useSharedValue: (init: unknown) => ({ value: init }),
    withSpring: (toValue: unknown) => toValue,
    withTiming: (toValue: unknown) => toValue,
    useAnimatedStyle: (fn: () => unknown) => fn(),
    default: {
      createAnimatedComponent: (component: unknown) => component,
      View: RN.View,
      Text: RN.Text,
      ScrollView: RN.ScrollView,
    },
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({}) as never),
}));
jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: {
    hiddenPwSalt: 'hidden_pw_salt',
    hiddenPwHash: 'hidden_pw_hash',
    hiddenBiometricUnlock: 'hidden_biometric_unlock',
  },
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(async () => {}),
  deleteSetting: jest.fn(async () => {}),
}));

jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../ui/Toast', () => ({ ToastHost: () => null }));
jest.mock('../ui/haptics', () => ({
  hapticSuccess: jest.fn(),
  hapticError: jest.fn(),
  hapticSelect: jest.fn(),
}));
jest.mock('../features/vault/ImagePickerModal', () => ({
  ImagePickerModal: () => null,
}));
jest.mock('../features/vault/ZoomableImage', () => ({
  ZoomableImage: () => null,
}));

function entry(uri: string, filename: string): VaultEntry {
  return { uri, filename, sizeBytes: 1024, addedAtMs: 1000, encrypted: true };
}

beforeEach(() => {
  jest.clearAllMocks();
  useVaultStore.setState({
    images: [entry('file:///docs/v/a.jpg.mrlc', 'a.jpg'), entry('file:///docs/v/b.jpg.mrlc', 'b.jpg')],
    files: [],
    imagesLoaded: true,
    filesLoaded: true,
  } as never);
});

describe('H-04: closing the viewer / leaving the screen wipes the display cache', () => {
  // NOTE: the unmount test runs FIRST on purpose — the RN Modal the viewer
  // test opens leaves the test renderer unable to run later unmount
  // cleanups, so each test pins one wiring path in an environment it
  // controls.
  it('unmounting the vault screen purges the display cache', async () => {
    const screen = await render(<VaultScreen kind="images" />);
    expect(mockPurgeViewerDisplayCache).not.toHaveBeenCalled();

    await screen.unmount();

    expect(mockPurgeViewerDisplayCache).toHaveBeenCalledTimes(1);
  });

  it('closeViewer calls purgeViewerDisplayCache', async () => {
    const screen = await render(<VaultScreen kind="images" />);

    // Open the fullscreen viewer on the first photo.
    fireEvent.press(screen.getByLabelText('a.jpg'));
    await waitFor(() => {
      expect(screen.getByLabelText(strings.close)).toBeTruthy();
    });
    expect(mockPurgeViewerDisplayCache).not.toHaveBeenCalled();

    // Close it — the decrypted display files must be wiped.
    fireEvent.press(screen.getByLabelText(strings.close));
    expect(mockPurgeViewerDisplayCache).toHaveBeenCalledTimes(1);

    await screen.unmount();
  });
});

