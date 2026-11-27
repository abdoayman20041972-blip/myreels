import { render, fireEvent, screen } from '@testing-library/react-native';
import { NotesFacade } from '../features/facade/NotesFacade';
import { CalculatorFacade } from '../features/facade/CalculatorFacade';
import { WeatherFacade } from '../features/facade/WeatherFacade';
import { searchCities } from '../services/facadeWeather';
import { saveFacadeNotes } from '../services/facadeNotesStore';
import { strings } from '../ui/strings.ar';
import { useFacadeStore } from '../state/facadeStore';
import {
  FACADE_ARM_WINDOW_MS,
  facadeArmUntil,
  isFacadeArmText,
  isFacadeArmed,
} from '../domain/facadeArm';

/**
 * Lock-screen entry from a facade is a sequence: save/submit "123" locally,
 * then the 1.5 s long press on the icon. A bare long press does nothing.
 */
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

beforeEach(() => useFacadeStore.getState().clearKey());

describe('arm rules', () => {
  it('window and text', () => {
    expect(isFacadeArmText(' 123 ')).toBe(true);
    expect(isFacadeArmText('1234')).toBe(false);
    expect(isFacadeArmed(facadeArmUntil(1000), 1000 + FACADE_ARM_WINDOW_MS - 1)).toBe(true);
    expect(isFacadeArmed(facadeArmUntil(1000), 1000 + FACADE_ARM_WINDOW_MS)).toBe(false);
    expect(isFacadeArmed(0, 5)).toBe(false);
  });
});

describe('weather facade lock-screen entry', () => {
  beforeEach(() => (searchCities as jest.Mock).mockClear());

  it('a bare long press on the icon does nothing', async () => {
    const onReveal = jest.fn();
    await render(<WeatherFacade lockMethod="pin" onReveal={onReveal} />);
    const icon = screen.getByTestId('weather-main-icon');
    await fireEvent(icon, 'longPress');
    expect(onReveal).not.toHaveBeenCalled();
  });

  it('123 submitted (no network), then long press, reveals once', async () => {
    const onReveal = jest.fn();
    await render(<WeatherFacade lockMethod="pin" onReveal={onReveal} />);
    const input = screen.getByPlaceholderText(strings.facadeWeatherSearch);
    await fireEvent.changeText(input, '123');
    await fireEvent(input, 'submitEditing');
    expect(searchCities).not.toHaveBeenCalled();
    expect(input.props.value).toBe('');
    const icon = screen.getByTestId('weather-main-icon');
    await fireEvent(icon, 'longPress');
    expect(onReveal).toHaveBeenCalledTimes(1);
    await fireEvent(icon, 'longPress');
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it('another search in between cancels the arm', async () => {
    const onReveal = jest.fn();
    await render(<WeatherFacade lockMethod="pin" onReveal={onReveal} />);
    const input = screen.getByPlaceholderText(strings.facadeWeatherSearch);
    await fireEvent.changeText(input, '123');
    await fireEvent(input, 'submitEditing');
    await fireEvent.changeText(input, 'Alexandria');
    await fireEvent(input, 'submitEditing');
    expect(searchCities).toHaveBeenCalledWith('Alexandria');
    await fireEvent(screen.getByTestId('weather-main-icon'), 'longPress');
    expect(onReveal).not.toHaveBeenCalled();
  });
});

describe('notes facade lock-screen entry', () => {
  beforeEach(() => (saveFacadeNotes as jest.Mock).mockClear());

  async function openNewNote(): Promise<void> {
    await fireEvent.press(screen.getByLabelText(strings.facadeNotesNew));
  }

  it('a bare long press on the notes icon does nothing', async () => {
    const onReveal = jest.fn();
    await render(<NotesFacade lockMethod="pin" onReveal={onReveal} />);
    await fireEvent(screen.getByRole('image'), 'longPress');
    expect(onReveal).not.toHaveBeenCalled();
  });

  it('123 saved as a TITLE keeps no note, then long press reveals', async () => {
    const onReveal = jest.fn();
    await render(<NotesFacade lockMethod="pin" onReveal={onReveal} />);
    await openNewNote();
    await fireEvent.changeText(screen.getByPlaceholderText(strings.facadeNotesTitleHint), '123');
    await fireEvent.press(screen.getByText(strings.facadeNotesSave));
    expect(saveFacadeNotes).not.toHaveBeenCalled();
    await fireEvent(screen.getByRole('image'), 'longPress');
    expect(onReveal).toHaveBeenCalledTimes(1);
  });
});

describe('calculator facade lock-screen entry', () => {
  const tap = async (label: string): Promise<void> => {
    await fireEvent.press(screen.getByLabelText(label));
  };
  const longEq = async (): Promise<void> => {
    await fireEvent(screen.getByLabelText('='), 'longPress');
  };
  const enter = async (): Promise<void> => {
    for (const k of ['1', '2', '3', '=']) {
      await tap(k);
    }
  };

  it('a long press on = or × alone does nothing', async () => {
    const onSecret = jest.fn();
    await render(<CalculatorFacade onSecret={onSecret} />);
    await longEq();
    await fireEvent(screen.getByLabelText('×'), 'longPress');
    expect(onSecret).not.toHaveBeenCalled();
  });

  it('123, = once, then long press on = reveals', async () => {
    const onSecret = jest.fn();
    await render(<CalculatorFacade onSecret={onSecret} />);
    await enter();
    expect(screen.getByText('123')).toBeTruthy();
    await longEq();
    expect(onSecret).toHaveBeenCalledTimes(1);
  });

  it('other expressions (12 x 13, 1234) never arm', async () => {
    const onSecret = jest.fn();
    await render(<CalculatorFacade onSecret={onSecret} />);
    for (const k of ['1', '2', '×', '1', '3', '=']) {
      await tap(k);
    }
    await longEq();
    await tap('C');
    for (const k of ['1', '2', '3', '4', '=']) {
      await tap(k);
    }
    await longEq();
    expect(onSecret).not.toHaveBeenCalled();
  });
});
