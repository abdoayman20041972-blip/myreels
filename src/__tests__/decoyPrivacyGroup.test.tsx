import { render, fireEvent, act } from '@testing-library/react-native';
import { DecoyPrivacyGroup } from '../features/settings/groups/DecoyPrivacyGroup';
import { useSettingsStore } from '../state/settingsStore';
import { strings } from '../ui/strings.ar';

const mockSheets: { mode: string; target?: string }[] = [];
jest.mock('../features/security/PinPadSheet', () => ({
  PinPadSheet: (p: { mode: string; target?: string }) => {
    mockSheets.push(p);
    return null;
  },
}));
jest.mock('../features/security/PasswordSheet', () => ({ PasswordSheet: () => null }));
jest.mock('../features/security/PatternSheet', () => ({ PatternSheet: () => null }));
jest.mock('../features/settings/AppIconSection', () => ({ AppIconSection: () => null }));
jest.mock('../services/decoyPin', () => ({ getDecoyKind: jest.fn(async () => 'pin') }));
jest.mock('../services/appLock', () => ({ isBiometricAvailable: jest.fn(async () => true) }));
jest.mock('../features/settings/SettingsSection', () => ({
  SettingsSection: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../features/settings/SegmentedControl', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    SegmentedControl: ({
      options,
      onSelect,
    }: {
      options: { value: unknown; label: string }[];
      onSelect: (v: unknown) => void;
    }) => (
      <>
        {options.map((o) => (
          <Pressable key={String(o.value)} onPress={() => onSelect(o.value)}>
            <Text>{o.label}</Text>
          </Pressable>
        ))}
      </>
    ),
  };
});
jest.mock('../features/settings/SettingRow', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    SettingRow: ({ label, onPress }: { label: string; onPress?: () => void }) => (
      <Pressable onPress={onPress}>
        <Text>{label}</Text>
      </Pressable>
    ),
  };
});

beforeEach(() => {
  mockSheets.length = 0;
  useSettingsStore.setState({ appLockEnabled: true, appLockMethod: 'pin' } as never);
});

describe('DecoyPrivacyGroup', () => {
  it('change secret opens the sheet in decoy-self mode only', async () => {
    const screen = await render(<DecoyPrivacyGroup />);
    await act(async () => {});
    await fireEvent.press(screen.getByText(strings.lockChangeSecret));
    expect(mockSheets[mockSheets.length - 1]).toMatchObject({ mode: 'change', target: 'decoy-self' });
    expect(mockSheets.every((s) => s.target === 'decoy-self')).toBe(true);
  });

  it('shows no hidden-folder, decoy-management or disable-lock rows', async () => {
    const screen = await render(<DecoyPrivacyGroup />);
    await act(async () => {});
    for (const label of [
      strings.openHiddenFolder,
      strings.showHiddenInFolders,
      strings.lockDisable,
      strings.vaultEncryption,
    ]) {
      expect(screen.queryByText(label)).toBeNull();
    }
  });

  it('picking another method does not open any sheet', async () => {
    const screen = await render(<DecoyPrivacyGroup />);
    await act(async () => {});
    await fireEvent.press(screen.getByText(strings.lockMethodPattern));
    expect(mockSheets.length).toBe(0);
  });
});
