import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { WeatherFacade } from '../features/facade/WeatherFacade';
import { searchCities } from '../services/facadeWeather';
import { strings } from '../ui/strings.ar';

jest.mock('../services/facadeWeather', () => ({
  fetchForecast: jest.fn(() => new Promise(() => undefined)),
  loadSavedCities: jest.fn(async () => []),
  loadWeatherCache: jest.fn(async () => null),
  saveSavedCities: jest.fn(),
  saveWeatherCache: jest.fn(),
  searchCities: jest.fn(async () => [
    { name: 'Alexandria', country: 'Egypt', latitude: 31.2, longitude: 29.9 },
  ]),
}));
jest.mock('expo-linear-gradient', () => ({
  LinearGradient: ({ children }: { children?: unknown }) => children ?? null,
}));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

async function type(lock: string | null, text: string): Promise<void> {
  await render(<WeatherFacade lockMethod={lock} />);
  await fireEvent.changeText(screen.getByPlaceholderText(strings.facadeWeatherSearch), text);
  await act(async () => {
    jest.advanceTimersByTime(600);
  });
}

describe('weather live search', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    (searchCities as jest.Mock).mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it('a city typed searches by itself and lists the result (no Enter)', async () => {
    await type('pin', 'Alex');
    expect(searchCities).toHaveBeenCalledWith('Alex');
    expect(screen.getByText(/Alexandria/)).toBeTruthy();
  });

  it('digit-only text (a PIN being typed) never reaches the network', async () => {
    await type('pin', '12');
    expect(searchCities).not.toHaveBeenCalled();
  });

  it('with a password lock nothing typed is searched live', async () => {
    await type('password', 'Alexandria99');
    expect(searchCities).not.toHaveBeenCalled();
  });

  it('shows a loading indicator, not a blank, while the first forecast loads', async () => {
    await render(<WeatherFacade lockMethod="pin" />);
    expect(screen.getByTestId('weather-loading')).toBeTruthy();
  });
});
