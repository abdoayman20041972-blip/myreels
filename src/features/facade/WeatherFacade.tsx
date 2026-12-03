import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  CACHE_TTL_MS,
  DEFAULT_CITY,
  citySearchIsSecretShaped,
  citySearchIsPasswordProbe,
  addSavedCity,
  removeSavedCity,
  upcomingHours,
  defaultCityForZone,
  describeWeather,
  type WeatherCity,
  type WeatherData,
} from '@/domain/facadeWeather';
import {
  fetchForecast,
  loadSavedCities,
  loadWeatherCache,
  saveSavedCities,
  saveWeatherCache,
  searchCities,
} from '@/services/facadeWeather';
import { isFacadeArmText } from '@/domain/facadeArm';
import { isFacadeKey } from '@/services/facadeKey';
import { consumeFacadeKey, facadeKeyArmed, useFacadeStore } from '@/state/facadeStore';
import { weatherGradient } from './weatherTheme';
import { absoluteFill } from '@/ui/theme';
import { strings } from '@/ui/strings.ar';

/**
 * Disguise: a small weather app (Open-Meteo, no key, no location permission).
 * Hidden: with a PIN lock, a four-digit entry submitted in the city box is
 * offered to `onTrySecret` and is NEVER sent to the network; a long press on
 * the big weather icon calls `onReveal` (the fixed route for every other lock type).
 */
type Props = {
  lockMethod: string | null;
  onTrySecret?: (text: string) => Promise<boolean>;
  /** Side-effect-free "is this the lock secret?" (swallows it when unarmed). */
  onProbeSecret?: (text: string) => Promise<boolean>;
  onReveal?: () => void;
};

function zone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    return null;
  }
}

export function WeatherFacade({
  lockMethod,
  onTrySecret,
  onProbeSecret,
  onReveal,
}: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [city, setCity] = useState<WeatherCity>(DEFAULT_CITY);
  const [data, setData] = useState<WeatherData | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [offline, setOffline] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<WeatherCity[]>([]);
  const [noResults, setNoResults] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const searchSeqRef = useRef(0);
  const [saved, setSaved] = useState<WeatherCity[]>([]);
  const [nowIso] = useState(() => {
    const d = new Date();
    const p2 = (n: number): string => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:00`;
  });
  // The 123 key (shared facade state) gates both the typed secret and the
  // hidden long press on the icon. Nothing visible changes.
  const revealIfArmed = useCallback(() => {
    if (consumeFacadeKey()) {
      onReveal?.();
    }
  }, [onReveal]);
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
        setLoading(false);
        return;
      }
    }
    setLoading(true);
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
    } finally {
      if (cityRef.current === c) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const cached = await loadWeatherCache();
      const start = cached?.city ?? defaultCityForZone(zone());
      setCity(start);
      const list = await loadSavedCities();
      setSaved(list.length > 0 ? list : [start]);
      await load(start, false);
    })();
  }, [load]);

  const submit = useCallback(async () => {
    const text = query.trim();
    searchSeqRef.current += 1; // a pending live search must not overwrite this submit
    const isKey = text.length >= 3 && (await isFacadeKey(text));
    // A plain search (not the key, not shaped like a secret) cancels a
    // pending key. Secret-shaped entries spend it in tryFacadeSecret.
    if (
      !isKey &&
      !citySearchIsSecretShaped(lockMethod, text) &&
      !citySearchIsPasswordProbe(lockMethod, text)
    ) {
      useFacadeStore.getState().clearKey();
    }
    if (text.length < 2) {
      return;
    }
    if (isKey) {
      // Step 1 of the lock-screen entry: swallowed locally. It looks like an
      // ordinary search with no match, and nothing is sent anywhere.
      useFacadeStore.getState().armKey(Date.now());
      setQuery('');
      setResults([]);
      setNoResults(true);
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
      // Probe-shaped text never reaches the network and is never searched:
      // with the key armed it is a real try (a match opens, a mismatch spends
      // the shared lockout), without it a silent local check that also spends
      // the lockout on a mismatch. A mismatch then lands on the same
      // "no results" screen as a search that found nothing, so nothing on
      // screen or in timing separates a guess from an ordinary search.
      if (facadeKeyArmed()) {
        if (await onTrySecret(text)) {
          setQuery('');
          return;
        }
      } else if (onProbeSecret) {
        await onProbeSecret(text);
      }
      setQuery('');
      setResults([]);
      setNoResults(true);
      return;
    }
    try {
      const found = await searchCities(text);
      setResults(found);
      setNoResults(found.length === 0);
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, [query, lockMethod, onTrySecret, onProbeSecret]);

  // Search-as-you-type. It NEVER runs for text that could be (part of) a lock
  // secret: digit-only text (a PIN being typed), anything with a password
  // lock (a prefix of the password must not reach the network), or the arm
  // text. Enter still submits as before.
  const liveOk = (text: string): boolean =>
    lockMethod !== 'password' &&
    text.length >= 2 &&
    !/^[0-9\s]+$/.test(text) &&
    !isFacadeArmText(text) &&
    !citySearchIsSecretShaped(lockMethod, text);
  const onQueryChange = (t: string): void => {
    setQuery(t);
    setNoResults(false);
    searchSeqRef.current += 1;
    const seq = searchSeqRef.current;
    const text = t.trim();
    if (!liveOk(text)) {
      setSearching(false);
      if (text.length < 2) {
        setResults([]);
      }
      return;
    }
    setSearching(true);
    setTimeout(() => {
      if (searchSeqRef.current !== seq) {
        return;
      }
      void searchCities(text)
        .then((found) => {
          if (searchSeqRef.current === seq) {
            setResults(found);
            setNoResults(found.length === 0);
            setOffline(false);
          }
        })
        .catch(() => {
          if (searchSeqRef.current === seq) {
            setOffline(true);
          }
        })
        .finally(() => {
          if (searchSeqRef.current === seq) {
            setSearching(false);
          }
        });
    }, 450);
  };

  const pick = (c: WeatherCity): void => {
    searchSeqRef.current += 1;
    setSearching(false);
    setCity(c);
    const next = addSavedCity(saved, c);
    setSaved(next);
    saveSavedCities(next);
    setResults([]);
    setNoResults(false);
    setQuery('');
    setData(null);
    void load(c, true);
  };

  const switchTo = (c: WeatherCity): void => {
    if (c.latitude === city.latitude && c.longitude === city.longitude) {
      return;
    }
    setCity(c);
    setData(null);
    void load(c, false);
  };
  const dropCity = (c: WeatherCity): void => {
    const next = removeSavedCity(saved, c);
    setSaved(next);
    saveSavedCities(next);
    if (c.latitude === city.latitude && c.longitude === city.longitude && next[0]) {
      switchTo(next[0]);
    }
  };

  const now = data ? describeWeather(data.code) : null;
  const hours = upcomingHours(data?.hours, nowIso, 24);
  const grad = weatherGradient(data?.code ?? 3, data?.isDay !== false);
  const today = data?.days[0];
  const time = updatedAt
    ? new Date(updatedAt).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <LinearGradient colors={grad} style={[styles.root, { paddingTop: insets.top + 8 }]}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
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
        <View style={styles.searchRow}>
          <Ionicons name="search" size={18} color="#DCE8F5" />
          <TextInput
            value={query}
            onChangeText={onQueryChange}
            onSubmitEditing={() => void submit()}
            placeholder={strings.facadeWeatherSearch}
            placeholderTextColor="#C3D4E6"
            style={styles.search}
            returnKeyType="search"
            autoCorrect={false}
          />
        </View>
        {searching ? <ActivityIndicator color="#DCE8F5" style={styles.searching} /> : null}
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
        {noResults && results.length === 0 ? (
          <Text style={styles.sub}>{strings.facadeWeatherNoResults}</Text>
        ) : null}
        {saved.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips}>
            {saved.map((c) => {
              const active = c.latitude === city.latitude && c.longitude === city.longitude;
              return (
                <Pressable
                  key={`${c.latitude},${c.longitude}`}
                  onPress={() => switchTo(c)}
                  onLongPress={() => dropCity(c)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
        <View style={styles.cityRow}>
          <Ionicons name="location" size={26} color="#FFFFFF" />
          <Text style={styles.city}>{city.name}</Text>
        </View>
        {/* The secret long press (1.5 s) lives on the big weather icon. It is
            ALWAYS drawn: before a forecast exists (offline, first load) a
            plain cloud stands in, so the way in never disappears. */}
        {!(data && now) && loading && !offline ? (
          <View style={styles.loadingBox} testID="weather-loading">
            <ActivityIndicator color="#FFFFFF" size="large" />
          </View>
        ) : null}
        {!(data && now) ? (
          <View style={styles.now}>
            <Pressable
              testID="weather-main-icon"
              onLongPress={revealIfArmed}
              delayLongPress={1500}
              accessibilityRole="image"
            >
              <Ionicons name="cloud-outline" size={84} color="#FFFFFF" />
            </Pressable>
          </View>
        ) : null}
        {data && now ? (
          <>
            <View style={styles.now}>
              <Pressable
                testID="weather-main-icon"
                onLongPress={revealIfArmed}
                delayLongPress={1500}
                accessibilityRole="image"
              >
                <Ionicons name={now.icon} size={84} color="#FFFFFF" />
              </Pressable>
              <Text style={styles.temp}>{Math.round(data.tempC)}°</Text>
              <Text style={styles.label}>{now.label}</Text>
              {today ? (
                <Text style={styles.sub}>
                  {strings.facadeWeatherHigh} {Math.round(today.maxC)}° · {strings.facadeWeatherLow}{' '}
                  {Math.round(today.minC)}°
                </Text>
              ) : null}
            </View>
            {hours.length > 0 ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{strings.facadeWeatherHourly}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  {hours.map((h, i) => (
                    <View key={h.time} style={styles.hour}>
                      <Text style={styles.hourTime}>
                        {i === 0 ? strings.facadeWeatherNow : h.time.slice(11, 13)}
                      </Text>
                      <Ionicons name={describeWeather(h.code).icon} size={24} color="#FFFFFF" />
                      <Text style={styles.hourTemp}>{Math.round(h.tempC)}°</Text>
                    </View>
                  ))}
                </ScrollView>
              </View>
            ) : null}
            <View style={styles.tiles}>
              <View style={styles.tile}>
                <Ionicons name="thermometer-outline" size={20} color="#DCE8F5" />
                <Text style={styles.tileValue}>{Math.round(data.feelsC)}°</Text>
                <Text style={styles.tileLabel}>{strings.facadeWeatherFeels}</Text>
              </View>
              <View style={styles.tile}>
                <Ionicons name="water-outline" size={20} color="#DCE8F5" />
                <Text style={styles.tileValue}>{Math.round(data.humidity)}%</Text>
                <Text style={styles.tileLabel}>{strings.facadeWeatherHumidity}</Text>
              </View>
              <View style={styles.tile}>
                <Ionicons name="flag-outline" size={20} color="#DCE8F5" />
                <Text style={styles.tileValue}>{Math.round(data.windKmh)}</Text>
                <Text style={styles.tileLabel}>{strings.facadeWeatherWind}</Text>
              </View>
            </View>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{strings.facadeWeatherDaily}</Text>
              {data.days.map((d, i) => (
                <View key={d.date} style={styles.day}>
                  <Text style={styles.dayName}>
                    {i === 0
                      ? strings.facadeWeatherToday
                      : new Date(`${d.date}T12:00:00`).toLocaleDateString('ar', {
                          weekday: 'long',
                        })}
                  </Text>
                  <Ionicons name={describeWeather(d.code).icon} size={22} color="#FFFFFF" />
                  <Text style={styles.dayTemp}>
                    {Math.round(d.maxC)}° / {Math.round(d.minC)}°
                  </Text>
                </View>
              ))}
            </View>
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
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  searching: { marginTop: 10 },
  loadingBox: { height: 120, alignItems: 'center', justifyContent: 'center' },
  root: { ...absoluteFill, paddingHorizontal: 18 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: 14,
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  search: { flex: 1, color: '#FFFFFF', paddingVertical: 10, fontSize: 16 },
  result: { paddingVertical: 10 },
  resultText: { color: '#FFFFFF', fontSize: 16 },
  chips: { marginBottom: 4, flexGrow: 0 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.16)',
    marginEnd: 8,
  },
  chipActive: { backgroundColor: '#FFFFFF' },
  chipText: { color: '#FFFFFF', fontSize: 14 },
  chipTextActive: { color: '#1E3A5F', fontWeight: '600' },
  cityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 10,
  },
  city: { color: '#FFFFFF', fontSize: 30, fontWeight: '600', textAlign: 'center' },
  now: { alignItems: 'center', marginVertical: 12 },
  temp: { color: '#FFFFFF', fontSize: 84, fontWeight: '200', lineHeight: 96 },
  label: { color: '#EAF2FA', fontSize: 20 },
  sub: { color: '#DCE8F5', fontSize: 14, textAlign: 'center', marginTop: 6 },
  card: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 12,
  },
  cardTitle: { color: '#DCE8F5', fontSize: 13, fontWeight: '600', marginBottom: 8 },
  hour: { alignItems: 'center', gap: 6, marginEnd: 18, minWidth: 40 },
  hourTime: { color: '#EAF2FA', fontSize: 13 },
  hourTemp: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  tiles: { flexDirection: 'row', gap: 10, marginTop: 12 },
  tile: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 18,
    paddingVertical: 14,
  },
  tileValue: { color: '#FFFFFF', fontSize: 22, fontWeight: '600' },
  tileLabel: { color: '#DCE8F5', fontSize: 12 },
  day: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.25)',
  },
  dayName: { color: '#FFFFFF', fontSize: 16, width: 110 },
  dayTemp: { color: '#FFFFFF', fontSize: 16, width: 90, textAlign: 'right' },
  updated: { color: '#DCE8F5', fontSize: 12, textAlign: 'center', marginTop: 14 },
  attribution: { color: '#DCE8F5', fontSize: 12, textAlign: 'center', marginTop: 8 },
});
