/**
 * PART-2 audit tests (Phase 8 — render states for the vault screens).
 *
 * The existing vault suites pin the viewer's cache-purge wiring and the
 * export/delete logic. This one walks the GRID through the states Phase 8
 * asks for: EMPTY (title + body + CTA present), POPULATED (the subtitle's
 * Arabic counted-noun forms at 1 / 2 / 5 / 11 / 1200 — the pluralizeCount
 * boundary numbers), very long filenames (no crash, row renders), and a
 * very large count (the subtitle keeps one string, no 99+ style overflow
 * here — the grid itself has no count badge).
 */
import { render } from '@testing-library/react-native';
import { VaultScreen } from '../features/vault/VaultScreen';
import { useVaultStore } from '../state/vaultStore';
import { strings } from '../ui/strings.ar';
import type { VaultEntry } from '../services/mediaVault';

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

jest.mock('react-native-reanimated', () => {
  const RN = require('react-native') as typeof import('react-native');
  return {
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
  return { uri, filename, sizeBytes: 2048, addedAtMs: 1730000000000, encrypted: true };
}

function setImages(entries: VaultEntry[]): void {
  useVaultStore.setState({
    images: entries,
    files: [],
    imagesLoaded: true,
    filesLoaded: true,
  } as never);
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('VaultScreen (images) — the empty state', () => {
  it('shows the empty title, body and the add CTA; no phantom cells', async () => {
    setImages([]);
    const screen = await render(<VaultScreen kind="images" />);

    expect(screen.getByText(strings.vaultImagesEmptyTitle)).toBeTruthy();
    expect(screen.getByText(strings.vaultImagesEmptyBody)).toBeTruthy();
    expect(screen.getByLabelText(strings.vaultAddImages)).toBeTruthy(); // header add
    expect(screen.getByText(strings.vaultAddImages)).toBeTruthy(); // CTA label
    // The subtitle carries the private-area promise, never a count of 0.
    expect(screen.getByText(strings.vaultSubtitlePrivate)).toBeTruthy();
  });
});

describe('VaultScreen (images) — populated subtitle counted-noun forms', () => {
  const cases: readonly (readonly [number, string])[] = [
    [1, 'صورة واحدة'],
    [2, 'صورتان'],
    [5, '5 صور'],
    [11, '11 صورة'],
    [1200, '1200 صورة'],
  ];

  for (const [count, expected] of cases) {
    it(`${count} entr${count === 1 ? 'y' : 'ies'} -> subtitle «${expected} · خاص»`, async () => {
      setImages(
        Array.from({ length: count }, (_, i) => entry(`file:///docs/v/p${i}.jpg.mrlc`, `p${i}.jpg`)),
      );
      const screen = await render(<VaultScreen kind="images" />);
      expect(
        screen.getByText(`${expected} · ${strings.vaultSubtitlePrivate}`),
      ).toBeTruthy();
    });
  }
});

describe('VaultScreen (files) — rows under adversarial names', () => {
  it('a very long mixed-script filename renders without crashing', async () => {
    const longName = `${'مباراة_الأهلي_vs_الزمالك_'.repeat(12)}final.mp4`;
    useVaultStore.setState({
      images: [],
      files: [entry('file:///docs/f/long.mrlc', longName)],
      imagesLoaded: true,
      filesLoaded: true,
    } as never);

    const screen = await render(<VaultScreen kind="files" />);
    // numberOfLines={2} clips VISUALLY; the node itself still carries the name.
    expect(screen.getByText(longName)).toBeTruthy();
    // Populated header add is icon-only — reach it through its label.
    expect(screen.getByLabelText(strings.vaultAddFiles)).toBeTruthy();
  });

  it('an empty files vault shows its own empty copy (not the images copy)', async () => {
    useVaultStore.setState({
      images: [],
      files: [],
      imagesLoaded: true,
      filesLoaded: true,
    } as never);

    const screen = await render(<VaultScreen kind="files" />);
    expect(screen.getByText(strings.vaultFilesEmptyTitle)).toBeTruthy();
    expect(screen.getByText(strings.vaultFilesEmptyBody)).toBeTruthy();
  });
});
