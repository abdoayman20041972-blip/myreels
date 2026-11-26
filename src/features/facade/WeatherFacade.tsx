import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/ui/Icon';
import {
  CACHE_TTL_MS,
  DEFAULT_CITY,
  citySearchIsSecretShaped,
  citySearchIsPasswordProbe,
  defaultCityForZone,
  describeWeather,
  type WeatherCity,
  type WeatherData,
} from '@/domain/facadeWeather';
import {
  fetchForecast,
  loadWeatherCache,
  saveWeatherCache,
  searchCities,
} from '@/services/facadeWeather';
import { absoluteFill } from '@/ui/theme';
import { strings } from '@/ui/strings.ar';

/**
 * Disguise: a small weather app (Open-Meteo, no key, no location permission).
 * Hidden: with a PIN lock, a four-digit entry submitted in the city box is
 * offered to `onTrySecret` and is NEVER sent to the network; a long press on
 * the city name calls `onReveal` (the fixed route for every other lock type).
 */
type Props = {
  lockMethod: string | null;
  onTrySecret?: (text: string, opts?: { countFailure?: boolean }) => Promise<boolean>;
  onReveal?: () => void;
};

function zone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    return null;
  }
}

export function WeatherFacade({ lockMethod, onTrySecret, onReveal }: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [city, setCity] = useState<WeatherCity>(DEFAULT_CITY);
  const [data, setData] = useState<WeatherData | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [offline, setOffline] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<WeatherCity[]>([]);
  const cityRef = useRef(city);
  cityRef.current = city;

  const load = useCallback(async (c: WeatherCity, force: boolean) => {
    const cached = await loadWeatherCache();
    const sameCity =
      cached != null &&
      cached.city.latitude === c.latitude &&
      cached.city.longitude === c.longitude;
    if (sameCity && cached.data) {
      setData(cached.data);
      setUpdatedAt(cached.fetchedAt);
      if (!force && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
        return;
      }
    }
    try {
      const fresh = await fetchForecast(c);
      if (cityRef.current === c) {
        setData(fresh);
        setUpdatedAt(Date.now());
        setOffline(false);
      }
      saveWeatherCache({ city: c, fetchedAt: Date.now(), data: fresh });
    } catch {
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const cached = await loadWeatherCache();
      const start = cached?.city ?? defaultCityForZone(zone());
      setCity(start);
      await load(start, false);
    })();
  }, [load]);

  const submit = useCallback(async () => {
    const text = query.trim();
    if (text.length < 2) {
      return;
    }
    if (citySearchIsSecretShaped(lockMethod, text)) {
      setQuery('');
      if (onTrySecret) {
        await onTrySecret(text);
      }
      return;
    }
    if (citySearchIsPasswordProbe(lockMethod, text) && onTrySecret) {
      // Silent local check first: a match unlocks (real or decoy) and the
      // text never reaches the network; a mismatch is an ordinary search.
      if (await onTrySecret(text, { countFailure: false })) {
        setQuery('');
        return;
      }
    }
    try {
      setResults(await searchCities(text));
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, [query, lockMethod, onTrySecret]);

  const pick = (c: WeatherCity): void => {
    setCity(c);
    setResults([]);
    setQuery('');
    setData(null);
    void load(c, true);
  };

  const now = data ? describeWeather(data.code) : null;
  const time = updatedAt
    ? new Date(updatedAt).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor="#FFFFFF"
            onRefresh={() => {
              setRefreshing(true);
              void load(city, true).finally(() => setRefreshing(false));
            }}
          />
        }
      >
        <TextInput
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => void submit()}
          placeholder={strings.facadeWeatherSearch}
          placeholderTextColor="#9FB3C8"
          style={styles.search}
          returnKeyType="search"
          autoCorrect={false}
        />
        {results.map((c) => (
          <Pressable
            key={`${c.latitude},${c.longitude}`}
            style={styles.result}
            onPress={() => pick(c)}
          >
            <Text style={styles.resultText}>
              {c.name}
              {c.country ? `، ${c.country}` : ''}
            </Text>
          </Pressable>
        ))}
        <View style={styles.cityRow}>
          <Pressable onLongPress={onReveal} delayLongPress={1500} accessibilityRole="image">
            <Icon name="partly-sunny" size={30} color="#FFFFFF" />
          </Pressable>
          <Text style={styles.city}>{city.name}</Text>
        </View>
        {data && now ? (
          <>
            <View style={styles.now}>
              <Icon name={now.icon} size={72} color="#FFFFFF" />
              <Text style={styles.temp}>{Math.round(data.tempC)}°</Text>
              <Text style={styles.label}>{now.label}</Text>
              <Text style={styles.sub}>
                {strings.facadeWeatherFeels} {Math.round(data.feelsC)}° ·{' '}
                {strings.facadeWeatherHumidity} {Math.round(data.humidity)}% ·{' '}
                {strings.facadeWeatherWind} {Math.round(data.windKmh)}
              </Text>
            </View>
            {data.days.map((d) => (
              <View key={d.date} style={styles.day}>
                <Text style={styles.dayName}>
                  {new Date(`${d.date}T12:00:00`).toLocaleDateString('ar', { weekday: 'long' })}
                </Text>
                <Icon name={describeWeather(d.code).icon} size={22} color="#FFFFFF" />
                <Text style={styles.dayTemp}>
                  {Math.round(d.maxC)}° / {Math.round(d.minC)}°
                </Text>
              </View>
            ))}
          </>
        ) : (
          <Text style={styles.sub}>{offline ? strings.facadeWeatherOffline : '...'}</Text>
        )}
        {data && time ? (
          <Text style={styles.updated}>
            {strings.facadeWeatherUpdated} {time}
            {offline ? ` · ${strings.facadeWeatherOffline}` : ''}
          </Text>
        ) : null}
        <Pressable onPress={() => void Linking.openURL('https://open-meteo.com/')}>
          <Text style={styles.attribution}>Weather data by Open-Meteo.com</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...absoluteFill, backgroundColor: '#1E3A5F', paddingHorizontal: 20 },
  search: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    color: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16,
    marginBottom: 8,
  },
  result: { paddingVertical: 10 },
  resultText: { color: '#FFFFFF', fontSize: 16 },
  cityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 12,
  },
  city: { color: '#FFFFFF', fontSize: 30, fontWeight: '600', textAlign: 'center' },
  now: { alignItems: 'center', marginVertical: 16 },
  temp: { color: '#FFFFFF', fontSize: 72, fontWeight: '200' },
  label: { color: '#DCE8F5', fontSize: 20 },
  sub: { color: '#B8CCE0', fontSize: 14, textAlign: 'center', marginTop: 6 },
  day: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.25)',
  },
  dayName: { color: '#FFFFFF', fontSize: 16, width: 110 },
  dayTemp: { color: '#FFFFFF', fontSize: 16, width: 90, textAlign: 'right' },
  updated: { color: '#8FA8C2', fontSize: 12, textAlign: 'center', marginTop: 14 },
  attribution: { color: '#8FA8C2', fontSize: 12, textAlign: 'center', marginTop: 8 },
});
