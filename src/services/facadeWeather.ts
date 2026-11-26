import { File, Paths } from 'expo-file-system';
import {
  forecastUrl,
  geocodeUrl,
  parseCities,
  parseForecast,
  type WeatherCity,
  type WeatherData,
} from '../domain/facadeWeather';

async function getJson(url: string, timeoutMs = 10000): Promise<unknown> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) {
      throw new Error(`http ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function searchCities(query: string): Promise<WeatherCity[]> {
  return parseCities(await getJson(geocodeUrl(query)));
}

export async function fetchForecast(city: WeatherCity): Promise<WeatherData> {
  const data = parseForecast(await getJson(forecastUrl(city)));
  if (!data) {
    throw new Error('bad forecast');
  }
  return data;
}

export type WeatherCache = { city: WeatherCity; fetchedAt: number; data: WeatherData | null };

function cacheFile(): File {
  return new File(Paths.document, 'facade-weather.json');
}

export async function loadWeatherCache(): Promise<WeatherCache | null> {
  try {
    const f = cacheFile();
    return f.exists ? (JSON.parse(await f.text()) as WeatherCache) : null;
  } catch {
    return null;
  }
}

export function saveWeatherCache(cache: WeatherCache): void {
  try {
    cacheFile().write(JSON.stringify(cache));
  } catch {
    // best effort
  }
}

function citiesFile(): File {
  return new File(Paths.document, 'facade-weather-cities.json');
}

export async function loadSavedCities(): Promise<WeatherCity[]> {
  try {
    const f = citiesFile();
    return f.exists ? parseCities({ results: JSON.parse(await f.text()) }) : [];
  } catch {
    return [];
  }
}

export function saveSavedCities(list: readonly WeatherCity[]): void {
  try {
    citiesFile().write(JSON.stringify(list));
  } catch {
    // best effort
  }
}
