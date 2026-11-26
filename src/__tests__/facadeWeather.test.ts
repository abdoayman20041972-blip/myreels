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
