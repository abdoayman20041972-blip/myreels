const mockRows = new Map<string, string>();
jest.mock('../data/db', () => ({ openDatabase: async () => ({}) }));
jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: { facadeKey: 'facade_key' },
  getSetting: async (_db: unknown, k: string) => mockRows.get(k) ?? null,
  setSetting: async (_db: unknown, k: string, v: string) => {
    mockRows.set(k, v);
  },
}));
jest.mock('../services/decoyUnlock', () => ({ evaluatePasswordUnlock: jest.fn(async () => 'fail') }));
jest.mock('../state/settingsStore', () => {
  const mockHook = (sel: (s: Record<string, unknown>) => unknown): unknown =>
    sel({ accentColor: '#C6FF3D', appLockMethod: 'pin' });
  mockHook.getState = () => ({ appLockMethod: 'pin' });
  return { useSettingsStore: mockHook };
});
jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../ui/IconChip', () => ({ IconChip: () => null }));
jest.mock('../ui/Sheet', () => {
  const { View } = jest.requireActual('react-native');
  return {
    Sheet: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
      visible ? <View>{children}</View> : null,
    SheetHandle: () => null,
  };
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { FacadeKeySection } from '../features/settings/FacadeKeySection';
import { isFacadeKey, resetFacadeKeyCache } from '../services/facadeKey';
import { useFacadeStore } from '../state/facadeStore';

const auth = (LocalAuthentication as unknown as { authenticateAsync: jest.Mock }).authenticateAsync;

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 650));

async function open(): Promise<void> {
  await render(<FacadeKeySection />);
  await fireEvent.press(screen.getByTestId('facade-key-row'));
}
async function type(t: string): Promise<void> {
  await fireEvent.changeText(screen.getByTestId('facade-key-input'), t);
}

beforeEach(async () => {
  await settle();
  mockRows.clear();
  resetFacadeKeyCache();
  auth.mockReset();
  auth.mockResolvedValue({ success: true });
  useFacadeStore.getState().setEnabled(true);
});

describe('key row', () => {
  it('is hidden when the disguise is off', async () => {
    useFacadeStore.getState().setEnabled(false);
    await render(<FacadeKeySection />);
    expect(screen.queryByTestId('facade-key-row')).toBeNull();
  });

  it('saving needs a fresh fingerprint without device-PIN fallback', async () => {
    await open();
    await type('98765');
    await fireEvent.press(screen.getByTestId('facade-key-save'));
    await waitFor(async () => expect(await isFacadeKey('98765')).toBe(true));
    expect(auth).toHaveBeenCalledTimes(1);
    expect(auth.mock.calls[0][0]).toEqual(expect.objectContaining({ disableDeviceFallback: true }));
    expect(await isFacadeKey('123')).toBe(false);
  });

  it('a failed fingerprint changes nothing', async () => {
    auth.mockResolvedValue({ success: false });
    await open();
    await type('98765');
    await fireEvent.press(screen.getByTestId('facade-key-save'));
    await waitFor(() => expect(auth).toHaveBeenCalled());
    expect(await isFacadeKey('123')).toBe(true);
    expect(await isFacadeKey('98765')).toBe(false);
  });

  it('a bad key is refused before any fingerprint prompt', async () => {
    await open();
    await type('1234');
    await fireEvent.press(screen.getByTestId('facade-key-save'));
    expect(auth).not.toHaveBeenCalled();
    expect(await isFacadeKey('1234')).toBe(false);
    await type('12');
    await fireEvent.press(screen.getByTestId('facade-key-save'));
    expect(auth).not.toHaveBeenCalled();
  });

  it('non-digits are filtered out as typed', async () => {
    await open();
    await type('9a8b7c6');
    expect(screen.getByTestId('facade-key-input').props.value).toBe('9876');
  });

  it('restore to 123 needs a fingerprint too', async () => {
    await open();
    await type('98765');
    await fireEvent.press(screen.getByTestId('facade-key-save'));
    await waitFor(async () => expect(await isFacadeKey('98765')).toBe(true));
    await settle();
    auth.mockClear();
    auth.mockResolvedValue({ success: false });
    await fireEvent.press(screen.getByTestId('facade-key-row'));
    await fireEvent.press(screen.getByTestId('facade-key-reset'));
    await waitFor(() => expect(auth).toHaveBeenCalledTimes(1));
    expect(await isFacadeKey('98765')).toBe(true);
    auth.mockResolvedValue({ success: true });
    await settle();
    await fireEvent.press(screen.getByTestId('facade-key-reset'));
    await waitFor(async () => expect(await isFacadeKey('123')).toBe(true));
  });
});
