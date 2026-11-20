import { fireEvent, render, waitFor, act } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { VaultScreen } from '../features/vault/VaultScreen';
import { useVaultStore } from '../state/vaultStore';
import { strings } from '../ui/strings.ar';
import type { VaultEntry } from '../services/mediaVault';

/**
 * H-15 (تقرير المرحلة 6) — «إرجاع إلى المعرض» asks MOVE vs COPY.
 *
 * The old flow silently kept the encrypted copy in the vault after a
 * successful gallery export — a duplicate the user never asked for. The
 * new flow shows an explicit choice; this file pins the contract:
 *  - the dialog offers copy / move / cancel,
 *  - MOVE deletes the vault entry ONLY after a confirmed export,
 *  - COPY keeps it,
 *  - a FAILED export never deletes anything.
 *
 * NOTE: everything runs inside ONE viewer session — opening the RN Modal
 * leaves this environment's renderer unable to mount later screens, so
 * each modal-touching suite keeps to a single session (same reason the
 * H-04 wiring lives in its own file).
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
const mockMediaVault = jest.requireMock('@/services/mediaVault') as {
  deleteVaultEntry: jest.Mock;
  exportVaultEntryToGallery: jest.Mock;
};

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

describe('H-15: export asks MOVE vs COPY (one viewer session)', () => {
  it('failed export never deletes; COPY keeps; MOVE deletes only after a confirmed export', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const screen = await render(<VaultScreen kind="images" />);

    // Open the fullscreen viewer on the first photo.
    fireEvent.press(screen.getByLabelText('a.jpg'));
    await waitFor(() => {
      expect(screen.getByLabelText(strings.close)).toBeTruthy();
    });

    const dialogButtons = (): Array<{ text: string; onPress: () => void }> => {
      expect(alertSpy).toHaveBeenCalled();
      const buttons = alertSpy.mock.calls[alertSpy.mock.calls.length - 1][2];
      expect(buttons).toBeDefined();
      return buttons as Array<{ text: string; onPress: () => void }>;
    };

    // ── 1) The ask dialog content ───────────────────────────────────────
    fireEvent.press(screen.getByRole('button', { name: strings.vaultExportAction }));
    expect(alertSpy.mock.calls[0][0]).toBe(strings.vaultExportAskTitle);
    expect(dialogButtons().map((b) => b.text)).toEqual([
      strings.cancel,
      strings.vaultExportCopyBtn,
      strings.vaultExportMoveBtn,
    ]);

    // ── 2) A FAILED export never deletes (even in move mode) ────────────
    mockMediaVault.exportVaultEntryToGallery.mockResolvedValueOnce(false);
    await act(async () => {
      dialogButtons().find((b) => b.text === strings.vaultExportMoveBtn)!.onPress();
    });
    expect(mockMediaVault.exportVaultEntryToGallery).toHaveBeenCalledWith(
      'file:///docs/v/a.jpg.mrlc',
    );
    expect(mockMediaVault.deleteVaultEntry).not.toHaveBeenCalled();

    // ── 3) COPY keeps the vault entry ────────────────────────────────────
    fireEvent.press(screen.getByRole('button', { name: strings.vaultExportAction }));
    await act(async () => {
      dialogButtons().find((b) => b.text === strings.vaultExportCopyBtn)!.onPress();
    });
    expect(mockMediaVault.deleteVaultEntry).not.toHaveBeenCalled();

    // ── 4) MOVE deletes the entry — only after the confirmed export ─────
    fireEvent.press(screen.getByRole('button', { name: strings.vaultExportAction }));
    await act(async () => {
      dialogButtons().find((b) => b.text === strings.vaultExportMoveBtn)!.onPress();
    });
    expect(mockMediaVault.exportVaultEntryToGallery).toHaveBeenCalledWith(
      'file:///docs/v/a.jpg.mrlc',
    );
    expect(mockMediaVault.deleteVaultEntry).toHaveBeenCalledWith('file:///docs/v/a.jpg.mrlc');

    alertSpy.mockRestore();
    await screen.unmount();
  });
});
