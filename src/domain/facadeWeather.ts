/** Pure helpers of the weather facade (Open-Meteo, no key). */
export type WeatherCity = {
  name: string;
  country: string;
  latitude: number;
  longitude: number;
};

export type WeatherDay = { date: string; code: number; maxC: number; minC: number };
export type WeatherHour = { time: string; tempC: number; code: number };
export type WeatherData = {
  /** Older cached forecasts lack these: the screen treats them as optional. */
  isDay?: boolean;
  hours?: WeatherHour[];
  tempC: number;
  feelsC: number;
  humidity: number;
  windKmh: number;
  code: number;
  days: WeatherDay[];
};

export const DEFAULT_CITY: WeatherCity = {
  name: 'القاهرة',
  country: 'مصر',
  latitude: 30.0444,
  longitude: 31.2357,
};

/** Cities for a few common time zones (default before the user picks). */
const ZONE_CITIES: Record<string, WeatherCity> = {
  'Africa/Cairo': DEFAULT_CITY,
  'Asia/Riyadh': { name: 'الرياض', country: 'السعودية', latitude: 24.6877, longitude: 46.7219 },
  'Asia/Dubai': { name: 'دبي', country: 'الإمارات', latitude: 25.0657, longitude: 55.1713 },
  'Asia/Baghdad': { name: 'بغداد', country: 'العراق', latitude: 33.3406, longitude: 44.4009 },
  'Asia/Amman': { name: 'عمّان', country: 'الأردن', latitude: 31.9454, longitude: 35.9284 },
  'Africa/Casablanca': {
    name: 'الدار البيضاء',
    country: 'المغرب',
    latitude: 33.5928,
    longitude: -7.6192,
  },
  'Africa/Algiers': { name: 'الجزائر', country: 'الجزائر', latitude: 36.7538, longitude: 3.0588 },
  'Africa/Tunis': { name: 'تونس', country: 'تونس', latitude: 36.8065, longitude: 10.1815 },
};

export function defaultCityForZone(zone: string | null | undefined): WeatherCity {
  return (zone != null ? ZONE_CITIES[zone] : undefined) ?? DEFAULT_CITY;
}

export function forecastUrl(c: Pick<WeatherCity, 'latitude' | 'longitude'>): string {
  return (
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${c.latitude}&longitude=${c.longitude}` +
    '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,is_day' +
    '&hourly=temperature_2m,weather_code' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=7'
  );
}

export function geocodeUrl(query: string): string {
  return `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query.trim())}&count=8&language=ar`;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function parseForecast(json: unknown): WeatherData | null {
  const j = json as {
    current?: Record<string, unknown>;
    daily?: Record<string, unknown[]>;
    hourly?: Record<string, unknown[]>;
  } | null;
  const cur = j?.current;
  const daily = j?.daily;
  if (!cur || !daily) {
    return null;
  }
  const tempC = num(cur.temperature_2m);
  const code = num(cur.weather_code);
  const dates = daily.time;
  if (tempC == null || code == null || !Array.isArray(dates)) {
    return null;
  }
  const days: WeatherDay[] = [];
  dates.forEach((d, i) => {
    const dc = num(daily.weather_code?.[i]);
    const mx = num(daily.temperature_2m_max?.[i]);
    const mn = num(daily.temperature_2m_min?.[i]);
    if (typeof d === 'string' && dc != null && mx != null && mn != null) {
      days.push({ date: d, code: dc, maxC: mx, minC: mn });
    }
  });
  const hours: WeatherHour[] = [];
  const ht = j?.hourly?.time;
  if (Array.isArray(ht)) {
    ht.forEach((t, i) => {
      const tc = num(j?.hourly?.temperature_2m?.[i]);
      const hc = num(j?.hourly?.weather_code?.[i]);
      if (typeof t === 'string' && tc != null && hc != null) {
        hours.push({ time: t, tempC: tc, code: hc });
      }
    });
  }
  return {
    isDay: num(cur.is_day) !== 0,
    hours,
    tempC,
    feelsC: num(cur.apparent_temperature) ?? tempC,
    humidity: num(cur.relative_humidity_2m) ?? 0,
    windKmh: num(cur.wind_speed_10m) ?? 0,
    code,
    days,
  };
}

export function parseCities(json: unknown): WeatherCity[] {
  const list = (json as { results?: unknown[] } | null)?.results;
  if (!Array.isArray(list)) {
    return [];
  }
  return list.flatMap((r) => {
    const o = r as Record<string, unknown>;
    const lat = num(o.latitude);
    const lon = num(o.longitude);
    return typeof o.name === 'string' && lat != null && lon != null
      ? [
          {
            name: o.name,
            country: typeof o.country === 'string' ? o.country : '',
            latitude: lat,
            longitude: lon,
          },
        ]
      : [];
  });
}

export type WeatherIcon = 'sunny' | 'partly-sunny' | 'cloudy' | 'rainy' | 'snow' | 'thunderstorm';

/** WMO weather interpretation codes (Open-Meteo docs) -> icon + Arabic label. */
export function describeWeather(code: number): { icon: WeatherIcon; label: string } {
  if (code === 0) {
    return { icon: 'sunny', label: 'صافٍ' };
  }
  if (code === 1 || code === 2) {
    return { icon: 'partly-sunny', label: 'غائم جزئيًا' };
  }
  if (code === 3) {
    return { icon: 'cloudy', label: 'غائم' };
  }
  if (code === 45 || code === 48) {
    return { icon: 'cloudy', label: 'ضباب' };
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return { icon: 'rainy', label: 'أمطار' };
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return { icon: 'snow', label: 'ثلوج' };
  }
  if (code >= 95) {
    return { icon: 'thunderstorm', label: 'عاصفة رعدية' };
  }
  return { icon: 'cloudy', label: 'غائم' };
}

/** A typed-secret attempt from the city box is allowed ONLY for a PIN lock
 *  (four digits can never be a city). It is never sent to the network. */
export function citySearchIsSecretShaped(method: string | null, text: string): boolean {
  return method === 'pin' && /^[0-9]{4}$/.test(text.trim());
}

export const CACHE_TTL_MS = 15 * 60 * 1000;

/** Weather search with a PASSWORD lock: text of 8 to 64 chars (the lock's own
 *  minimum) is checked locally first, silently and uncounted. A mismatch
 *  continues as a normal city search; a match unlocks and nothing is sent. */
export function citySearchIsPasswordProbe(method: string | null, text: string): boolean {
  const t = text.trim();
  return method === 'password' && t.length >= 8 && t.length <= 64;
}

/** The next `count` hourly entries starting at the hour of `nowIso` (local
 *  `YYYY-MM-DDTHH:mm` as Open-Meteo returns with timezone=auto). */
export function upcomingHours(
  hours: readonly WeatherHour[] | undefined,
  nowIso: string,
  count = 24,
): WeatherHour[] {
  if (!hours) {
    return [];
  }
  const startHour = nowIso.slice(0, 13);
  const i = hours.findIndex((h) => h.time.slice(0, 13) >= startHour);
  return i < 0 ? [] : hours.slice(i, i + count);
}

export const MAX_SAVED_CITIES = 6;

const sameCity = (a: WeatherCity, b: WeatherCity): boolean =>
  a.latitude === b.latitude && a.longitude === b.longitude;

/** Adds a city to the saved list (most recent first, no duplicates, capped). */
export function addSavedCity(list: readonly WeatherCity[], city: WeatherCity): WeatherCity[] {
  return [city, ...list.filter((c) => !sameCity(c, city))].slice(0, MAX_SAVED_CITIES);
}

/** Removes a city but never empties the list. */
export function removeSavedCity(list: readonly WeatherCity[], city: WeatherCity): WeatherCity[] {
  const next = list.filter((c) => !sameCity(c, city));
  return next.length === 0 ? [...list] : next;
}
