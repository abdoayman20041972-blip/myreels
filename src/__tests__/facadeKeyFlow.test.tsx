import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { NotesFacade } from '../features/facade/NotesFacade';
import { CalculatorFacade } from '../features/facade/CalculatorFacade';
import { WeatherFacade } from '../features/facade/WeatherFacade';
import { facadeSecretMatches, tryFacadeSecret } from '../services/facadeUnlock';
import { searchCities } from '../services/facadeWeather';
import { useFacadeStore, facadeKeyArmed } from '../state/facadeStore';
import { useLockStore } from '../state/lockStore';
import { strings } from '../ui/strings.ar';

/** Real facades wired to the REAL tryFacadeSecret: the whole 123 key flow. */
const mockEval = jest.fn();
jest.mock('../services/decoyUnlock', () => ({
  evaluatePinUnlock: (...a: unknown[]) => mockEval(...a),
  evaluatePasswordUnlock: (...a: unknown[]) => mockEval(...a),
}));
jest.mock('../services/decoySession', () => ({
  enterDecoySession: jest.fn(async () => undefined),
  leaveDecoySession: jest.fn(async () => undefined),
}));
const mockRegister = jest.fn(() => ({ lockedUntil: 0 }));
let mockSettings: Record<string, unknown> = {};
jest.mock('../state/settingsStore', () => ({
  useSettingsStore: { getState: () => mockSettings },
}));
jest.mock('../services/facadeWeather', () => ({
  fetchForecast: jest.fn(() => new Promise(() => undefined)),
  loadSavedCities: jest.fn(async () => []),
  loadWeatherCache: jest.fn(async () => null),
  saveSavedCities: jest.fn(),
  saveWeatherCache: jest.fn(),
  searchCities: jest.fn(async () => []),
}));
jest.mock('../services/facadeNotesStore', () => ({
  loadFacadeNotes: jest.fn(async () => []),
  saveFacadeNotes: jest.fn(),
}));
jest.mock('expo-linear-gradient', () => ({
  LinearGradient: ({ children }: { children?: unknown }) => children ?? null,
}));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

function setup(method: 'pin' | 'password' | 'pattern'): void {
  jest.clearAllMocks();
  mockEval.mockImplementation(async (secret: string) => (secret === 'GOODPIN1' || secret === '1234' ? 'real' : 'fail'));
  mockSettings = {
    appLockMethod: method,
    appLockLockUntil: 0,
    verifyAppLockPin: jest.fn(),
    verifyAppLockPassword: jest.fn(),
    registerAppLockFailure: mockRegister,
    resetAppLockFailures: jest.fn(),
  };
  useLockStore.getState().setLocked(true);
  useFacadeStore.getState().engage('notes');
}

describe('notes: key in the TITLE, then the secret', () => {
  async function saveTitle(title: string, body = ''): Promise<void> {
    await fireEvent.press(screen.getByLabelText(strings.facadeNotesNew));
    await fireEvent.changeText(screen.getByPlaceholderText(strings.facadeNotesTitleHint), title);
    if (body) {
      await fireEvent.changeText(screen.getByPlaceholderText(strings.facadeNotesBodyHint), body);
    }
    await fireEvent.press(screen.getByText(strings.facadeNotesSave));
  }

  it('the PIN as a title WITHOUT the key opens nothing', async () => {
    setup('pin');
    await render(<NotesFacade lockMethod="pin" onTrySecret={tryFacadeSecret} />);
    await saveTitle('1234');
    expect(useLockStore.getState().locked).toBe(true);
    expect(mockEval).not.toHaveBeenCalled();
  });

  it('123 as the BODY (not the title) does not arm', async () => {
    setup('pin');
    await render(<NotesFacade lockMethod="pin" onTrySecret={tryFacadeSecret} />);
    await saveTitle('', '123');
    expect(facadeKeyArmed()).toBe(false);
  });

  it('title 123 saved, then title 1234 saved, opens the app', async () => {
    setup('pin');
    await render(<NotesFacade lockMethod="pin" onTrySecret={tryFacadeSecret} />);
    await saveTitle('123');
    expect(facadeKeyArmed()).toBe(true);
    await saveTitle('1234');
    expect(useLockStore.getState().locked).toBe(false);
  });

  it('a normal note saved between key and secret cancels the key', async () => {
    setup('pin');
    await render(<NotesFacade lockMethod="pin" onTrySecret={tryFacadeSecret} />);
    await saveTitle('123');
    await saveTitle('Shopping', 'milk');
    expect(facadeKeyArmed()).toBe(false);
    await saveTitle('1234');
    expect(useLockStore.getState().locked).toBe(true);
  });

  it('a wrong secret after the key counts once and spends the key', async () => {
    setup('pin');
    await render(<NotesFacade lockMethod="pin" onTrySecret={tryFacadeSecret} />);
    await saveTitle('123');
    await saveTitle('9999');
    expect(mockRegister).toHaveBeenCalledTimes(1);
    await saveTitle('1234');
    expect(useLockStore.getState().locked).toBe(true);
  });

  it('password lock: the password as a title opens only after the key', async () => {
    setup('password');
    await render(<NotesFacade lockMethod="password" onTrySecret={tryFacadeSecret} />);
    await saveTitle('GOODPIN1');
    expect(useLockStore.getState().locked).toBe(true);
    await saveTitle('123');
    await saveTitle('GOODPIN1');
    expect(useLockStore.getState().locked).toBe(false);
  });
});

describe('weather: key in the SEARCH box, then the secret', () => {
  async function search(text: string): Promise<void> {
    const input = screen.getByPlaceholderText(strings.facadeWeatherSearch);
    await fireEvent.changeText(input, text);
    await fireEvent(input, 'submitEditing');
  }
  const props = { onTrySecret: tryFacadeSecret, onProbeSecret: facadeSecretMatches } as const;

  it('PIN lock: 1234 without the key opens nothing and is never searched', async () => {
    setup('pin');
    await render(<WeatherFacade lockMethod="pin" {...props} />);
    await search('1234');
    expect(useLockStore.getState().locked).toBe(true);
    expect(searchCities).not.toHaveBeenCalled();
  });

  it('PIN lock: 123 then 1234 opens', async () => {
    setup('pin');
    await render(<WeatherFacade lockMethod="pin" {...props} />);
    await search('123');
    await search('1234');
    expect(useLockStore.getState().locked).toBe(false);
    expect(searchCities).not.toHaveBeenCalled();
  });

  it('password lock: the real password typed WITHOUT the key is swallowed (never reaches the network, opens nothing)', async () => {
    setup('password');
    await render(<WeatherFacade lockMethod="password" {...props} />);
    await search('GOODPIN1');
    expect(useLockStore.getState().locked).toBe(true);
    expect(searchCities).not.toHaveBeenCalled();
  });

  it('password lock: an ordinary 8+ char city is still searched', async () => {
    setup('password');
    await render(<WeatherFacade lockMethod="password" {...props} />);
    await search('Alexandria');
    expect(searchCities).toHaveBeenCalledWith('Alexandria');
  });

  it('password lock: a wrong secret counts a failure and then searches as a city', async () => {
    setup('password');
    mockRegister.mockClear();
    await render(<WeatherFacade lockMethod="password" {...props} />);
    await search('wrongsecret1');
    expect(mockRegister).toHaveBeenCalledTimes(1);
    expect(searchCities).toHaveBeenCalledWith('wrongsecret1');
  });

  it('password lock: 123 then the password opens', async () => {
    setup('password');
    await render(<WeatherFacade lockMethod="password" {...props} />);
    await search('123');
    await search('GOODPIN1');
    expect(useLockStore.getState().locked).toBe(false);
    expect(searchCities).not.toHaveBeenCalled();
  });

  it('a city search between the key and the secret cancels the key', async () => {
    setup('pin');
    await render(<WeatherFacade lockMethod="pin" {...props} />);
    await search('123');
    await search('Cairo');
    await search('1234');
    expect(useLockStore.getState().locked).toBe(true);
  });

  it('live typing never arms the key or opens anything', async () => {
    jest.useFakeTimers();
    setup('pin');
    await render(<WeatherFacade lockMethod="pin" {...props} />);
    await fireEvent.changeText(screen.getByPlaceholderText(strings.facadeWeatherSearch), '123');
    await act(async () => {
      jest.advanceTimersByTime(700);
    });
    expect(facadeKeyArmed()).toBe(false);
    jest.useRealTimers();
  });
});

describe('calculator: 123 =, then PIN = or long-press =', () => {
  const tap = async (label: string): Promise<void> => {
    await fireEvent.press(screen.getByLabelText(label));
  };
  const keys = async (ks: string[]): Promise<void> => {
    for (const k of ks) {
      await tap(k);
    }
  };

  it('1234 = without the key is just arithmetic (shows 1234)', async () => {
    setup('pin');
    await render(<CalculatorFacade onPinCandidate={tryFacadeSecret} />);
    await keys(['1', '2', '3', '4', '=']);
    expect(useLockStore.getState().locked).toBe(true);
    expect(screen.getByText('1234')).toBeTruthy();
  });

  it('123 = then 1234 = opens the app', async () => {
    setup('pin');
    await render(<CalculatorFacade onPinCandidate={tryFacadeSecret} />);
    await keys(['1', '2', '3', '=', 'C', '1', '2', '3', '4', '=']);
    expect(useLockStore.getState().locked).toBe(false);
  });

  it('123 = then long-press = reveals the lock screen, once', async () => {
    setup('password');
    const onSecret = jest.fn();
    await render(<CalculatorFacade onPinCandidate={tryFacadeSecret} onSecret={onSecret} />);
    await keys(['1', '2', '3', '=']);
    await fireEvent(screen.getByLabelText('='), 'longPress');
    await fireEvent(screen.getByLabelText('='), 'longPress');
    expect(onSecret).toHaveBeenCalledTimes(1);
  });

  it('a wrong PIN after the key spends it: the long press then does nothing', async () => {
    setup('pin');
    const onSecret = jest.fn();
    await render(<CalculatorFacade onPinCandidate={tryFacadeSecret} onSecret={onSecret} />);
    await keys(['1', '2', '3', '=', 'C', '9', '9', '9', '9', '=']);
    await fireEvent(screen.getByLabelText('='), 'longPress');
    expect(onSecret).not.toHaveBeenCalled();
    expect(mockRegister).toHaveBeenCalledTimes(1);
  });

  it('long press without the key does nothing', async () => {
    setup('pin');
    const onSecret = jest.fn();
    await render(<CalculatorFacade onSecret={onSecret} />);
    await fireEvent(screen.getByLabelText('='), 'longPress');
    expect(onSecret).not.toHaveBeenCalled();
  });
});
