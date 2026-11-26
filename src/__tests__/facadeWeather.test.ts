import {
  citySearchIsSecretShaped,
  defaultCityForZone,
  describeWeather,
  forecastUrl,
  geocodeUrl,
  parseCities,
  parseForecast,
} from '../domain/facadeWeather';

describe('facade weather', () => {
  const sample = {
    current: {
      temperature_2m: 13.7,
      apparent_temperature: 12,
      relative_humidity_2m: 60,
      weather_code: 3,
      wind_speed_10m: 9.5,
    },
    daily: {
      time: ['2026-11-26', '2026-11-27'],
      weather_code: [3, 61],
      temperature_2m_max: [20, 18],
      temperature_2m_min: [10, 9],
    },
  };
  it('parses a forecast and rejects garbage', () => {
    const d = parseForecast(sample);
    expect(d?.tempC).toBe(13.7);
    expect(d?.days).toHaveLength(2);
    expect(parseForecast({})).toBeNull();
    expect(parseForecast(null)).toBeNull();
  });
  it('parses geocoding results', () => {
    expect(
      parseCities({
        results: [{ name: 'القاهرة', country: 'مصر', latitude: 30, longitude: 31 }, { name: 'x' }],
      }),
    ).toEqual([{ name: 'القاهرة', country: 'مصر', latitude: 30, longitude: 31 }]);
    expect(parseCities({})).toEqual([]);
  });
  it('builds urls without a key and encodes the query', () => {
    expect(forecastUrl({ latitude: 1, longitude: 2 })).toContain('latitude=1&longitude=2');
    expect(geocodeUrl(' a b ')).toContain('name=a%20b');
    expect(forecastUrl({ latitude: 1, longitude: 2 })).not.toMatch(/key|token/i);
  });
  it('maps codes to icons and defaults the city from the zone', () => {
    expect(describeWeather(0).icon).toBe('sunny');
    expect(describeWeather(63).icon).toBe('rainy');
    expect(describeWeather(95).icon).toBe('thunderstorm');
    expect(defaultCityForZone('Asia/Dubai').name).toBe('دبي');
    expect(defaultCityForZone('Mars/Base').name).toBe('القاهرة');
  });
  it('never treats a city name as a secret, and only a PIN shape is one', () => {
    expect(citySearchIsSecretShaped('pin', '1234')).toBe(true);
    expect(citySearchIsSecretShaped('pin', 'London')).toBe(false);
    expect(citySearchIsSecretShaped('password', '1234')).toBe(false);
  });
});

import { weatherGradient } from '../features/facade/weatherTheme';

describe('facade weather extras', () => {
  const { addSavedCity, removeSavedCity, upcomingHours, MAX_SAVED_CITIES } =
    jest.requireActual('../domain/facadeWeather');
  const c = (n: number) => ({ name: `c${n}`, country: '', latitude: n, longitude: n });
  it('parses hourly + is_day, old shape still parses', () => {
    const d = parseForecast({
      current: { temperature_2m: 1, weather_code: 0, is_day: 0 },
      daily: { time: [] },
      hourly: { time: ['2026-11-26T10:00', 'x'], temperature_2m: [3, 4], weather_code: [1, 2] },
    });
    expect(d?.isDay).toBe(false);
    expect(d?.hours).toHaveLength(2);
  });
  it('upcoming hours start at the current hour', () => {
    const hrs = ['09', '10', '11', '12'].map((h) => ({
      time: `2026-11-26T${h}:00`,
      tempC: 1,
      code: 0,
    }));
    expect(
      upcomingHours(hrs, '2026-11-26T10:40', 2).map((h: { time: string }) => h.time.slice(11, 13)),
    ).toEqual(['10', '11']);
    expect(upcomingHours(undefined, '2026-11-26T10:40')).toEqual([]);
  });
  it('gradient depends on condition and day/night', () => {
    expect(weatherGradient(0, true)).not.toEqual(weatherGradient(0, false));
    expect(weatherGradient(61, true)).not.toEqual(weatherGradient(0, true));
  });
  it('saved cities: no duplicates, capped, never emptied', () => {
    let l = addSavedCity([], c(1));
    l = addSavedCity(l, c(1));
    expect(l).toHaveLength(1);
    for (let i = 2; i < 12; i += 1) {
      l = addSavedCity(l, c(i));
    }
    expect(l).toHaveLength(MAX_SAVED_CITIES);
    expect(removeSavedCity([c(1)], c(1))).toHaveLength(1);
    expect(removeSavedCity([c(1), c(2)], c(1))).toEqual([c(2)]);
  });
});
