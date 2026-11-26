import { render, fireEvent, act } from '@testing-library/react-native';
import { DecoyPinSection } from '../features/settings/DecoyPinSection';
import { useSettingsStore } from '../state/settingsStore';

/**
 * Setting, changing or removing the decoy secret first proves the REAL one:
 * a verify sheet opens before the set sheet / the remove confirm.
 */

const mockSheetProps: { mode: string; onDone: () => void; target?: string }[] = [];
jest.mock('../features/security/PinPadSheet', () => ({
  PinPadSheet: (p: { mode: string; onDone: () => void; target?: string }) => {
    mockSheetProps.push(p);
    return null;
  },
}));
jest.mock('../features/security/PasswordSheet', () => ({ PasswordSheet: () => null }));
jest.mock('../features/security/PatternSheet', () => ({ PatternSheet: () => null }));
jest.mock('../services/decoyPin', () => ({
  getDecoyKind: jest.fn(async () => 'pin'),
  clearDecoyPin: jest.fn(async () => {}),
}));
const mockAlert = jest.fn();
jest.mock('../ui/appDialog', () => ({ appAlert: (...a: unknown[]) => mockAlert(...a) }));
jest.mock('../features/settings/SettingsSection', () => ({
  SettingsSection: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../features/settings/SettingRow', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    SettingRow: ({ label, onPress }: { label: string; onPress: () => void }) => (
      <Pressable onPress={onPress}>
        <Text>{label}</Text>
      </Pressable>
    ),
  };
});

const decoyService = jest.requireMock('../services/decoyPin');

beforeEach(() => {
  mockSheetProps.length = 0;
  mockAlert.mockClear();
  decoyService.clearDecoyPin.mockClear();
  useSettingsStore.setState({ appLockEnabled: true, appLockMethod: 'pin' } as never);
});

const last = () => mockSheetProps[mockSheetProps.length - 1];

describe('decoy section needs the real secret first', () => {
  it('change: a verify sheet comes first, the set sheet only after it passes', async () => {
    const screen = await render(<DecoyPinSection />);
    await act(async () => {});
    const labels = screen.queryAllByText(/.+/).map((n) => n.props.children);
    expect(labels.length).toBeGreaterThan(0);
    await fireEvent.press(screen.getAllByText(/.+/)[0]);
    expect(last().mode).toBe('verify');
    expect(mockSheetProps.some((p) => p.mode === 'set')).toBe(false);
    await act(async () => last().onDone());
    expect(last().mode).toBe('set');
    expect(last().target).toBe('decoy');
  });

  it('remove: nothing is asked or removed until the real secret verifies', async () => {
    const screen = await render(<DecoyPinSection />);
    await act(async () => {});
    const rows = screen.getAllByText(/.+/);
    await fireEvent.press(rows[1]); // the remove row (visible once a decoy exists)
    expect(last().mode).toBe('verify');
    expect(mockAlert).not.toHaveBeenCalled();
    expect(decoyService.clearDecoyPin).not.toHaveBeenCalled();
    await act(async () => last().onDone());
    expect(mockAlert).toHaveBeenCalledTimes(1);
    expect(decoyService.clearDecoyPin).not.toHaveBeenCalled(); // still needs the confirm
  });
});
