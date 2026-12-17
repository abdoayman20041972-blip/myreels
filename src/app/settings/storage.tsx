import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { appAlert } from '@/ui/appDialog';
import { useUiStore } from '@/state/uiStore';
import { useLibraryStore } from '@/state/libraryStore';
import { isDecoySession } from '@/state/decoyStore';
import { ensureVideoSizes } from '@/services/videoSizes';
import { deleteVideosCounted } from '@/services/videoDelete';
import { deleteToastText } from '@/domain/deleteToast';
import { deleteToastStrings } from '@/ui/deleteToastStrings';
import { computeSpaceUsage, formatBytes } from '@/domain/spaceAnalyzer';
import { displayVideoName } from '@/domain/displayName';
import {
  PLAYBACK_WINDOW_PRESETS,
  presetIndexFor,
  type PlaybackCacheConfig,
  type PlaybackWindowBounds,
} from '@/domain/playbackCache';
import { getPlaybackCacheConfig, setPlaybackCacheConfig } from '@/services/storageSettings';
import { updatePlaybackWindowConfig } from '@/services/playbackWindow';
import { clearTempCachesNow, tempCacheBytes } from '@/services/tempCaches';
import { scanStorageBreakdown, type StorageBreakdown } from '@/services/storageUsage';
import { colors, fonts, fontSizes, radius, softShadow, spacing, tints } from '@/ui/theme';

const SEGMENT_COLORS = [tints.cyan, tints.violet, tints.green, tints.amber, tints.blue, tints.pink] as const;
const MAX_SEGMENTS = 5;

/** Space analyzer (prompt 2.3): total used, per-folder split, top-10 videos. */
export default function StorageAnalyzer() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const videos = useLibraryStore((s) => s.videos);
  const folders = useLibraryStore((s) => s.folders);
  const showToast = useUiStore((s) => s.showToast);

  useEffect(() => {
    void ensureVideoSizes();
  }, []);

  // 8.3.0 — the playback-cache policy and the real internal/external footprint.
  const decoy = isDecoySession();
  const [cacheCfg, setCacheCfg] = useState<PlaybackCacheConfig | null>(null);
  const [tempBytes, setTempBytes] = useState(0);
  const [breakdown, setBreakdown] = useState<StorageBreakdown | null>(null);

  const reloadCacheState = useCallback(() => {
    void getPlaybackCacheConfig().then(setCacheCfg);
    setTempBytes(tempCacheBytes());
    void scanStorageBreakdown().then(setBreakdown);
  }, []);

  useEffect(() => {
    if (decoy) {
      return;
    }
    reloadCacheState();
  }, [decoy, reloadCacheState]);

  const applyCache = useCallback(
    (patch: Partial<PlaybackCacheConfig>) => {
      void setPlaybackCacheConfig(patch).then((next) => {
        setCacheCfg(next);
        // Live: the new window/warm cap applies now, not at the next launch.
        updatePlaybackWindowConfig(next);
      });
    },
    [],
  );

  const clearNow = useCallback(() => {
    void clearTempCachesNow().then((result) => {
      showToast(
        result.freedBytes > 0
          ? strings.playCacheClearedToast.replace('%1', formatBytes(result.freedBytes))
          : strings.playCacheNothingToast,
      );
      reloadCacheState();
    });
  }, [reloadCacheState, showToast]);

  const usage = useMemo(() => computeSpaceUsage(videos.values(), 10), [videos]);
  const nameOf = (folderId: string): string => folders.get(folderId)?.display_name ?? strings.unsorted;

  const shown = usage.byFolder.slice(0, MAX_SEGMENTS);
  const restBytes = usage.byFolder.slice(MAX_SEGMENTS).reduce((n, f) => n + f.bytes, 0);

  const confirmDelete = (id: string, title: string): void => {
    appAlert(strings.deleteFromDeviceTitle, title, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.delete,
        style: 'destructive',
        onPress: () => {
          void deleteVideosCounted([id]).then((result) => {
            showToast(deleteToastText(result, deleteToastStrings));
          });
        },
      },
    ]);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.back} hitSlop={10} accessibilityRole="button" accessibilityLabel={strings.backToSettings}>
          <Icon name="chevron-forward" size={26} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>{strings.spaceAnalyzerTitle}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.cardLabel}>{strings.spaceTotal}</Text>
          <Text style={styles.total}>{formatBytes(usage.totalBytes)}</Text>
          {usage.totalBytes > 0 ? (
            <View style={styles.bar}>
              {shown.map((f, i) => (
                <View key={f.folderId} style={{ flex: f.bytes, backgroundColor: SEGMENT_COLORS[i % SEGMENT_COLORS.length] }} />
              ))}
              {restBytes > 0 ? <View style={{ flex: restBytes, backgroundColor: colors.textSecondary }} /> : null}
            </View>
          ) : null}
          {usage.unknownCount > 0 ? (
            <Text style={styles.note}>
              {strings.spaceMeasuring} ({usage.unknownCount})
            </Text>
          ) : null}
          {shown.map((f, i) => (
            <View key={f.folderId} style={styles.legendRow}>
              <View style={[styles.dot, { backgroundColor: SEGMENT_COLORS[i % SEGMENT_COLORS.length] }]} />
              <Text style={styles.legendName} numberOfLines={1}>
                {nameOf(f.folderId)}
              </Text>
              <Text style={styles.legendSize}>{formatBytes(f.bytes)}</Text>
            </View>
          ))}
          {restBytes > 0 ? (
            <View style={styles.legendRow}>
              <View style={[styles.dot, { backgroundColor: colors.textSecondary }]} />
              <Text style={styles.legendName}>{strings.spaceOthers}</Text>
              <Text style={styles.legendSize}>{formatBytes(restBytes)}</Text>
            </View>
          ) : null}
        </View>

        {decoy ? null : (
          <>
            <Text style={styles.sectionTitle}>{strings.playCacheTitle}</Text>
            <View style={styles.card}>
              <Text style={styles.note}>{strings.playCacheNote}</Text>
              <Text style={styles.cardLabel}>{strings.playCacheWindowTitle}</Text>
              {PLAYBACK_WINDOW_PRESETS.map((preset: PlaybackWindowBounds) => {
                const selected = cacheCfg != null && presetIndexFor(cacheCfg) === presetIndexFor(preset);
                return (
                  <Pressable
                    key={`${preset.before}/${preset.after}`}
                    onPress={() => applyCache({ before: preset.before, after: preset.after })}
                    style={styles.option}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                  >
                    <Icon
                      name={selected ? 'radio-button-on' : 'radio-button-off'}
                      size={22}
                      color={selected ? colors.text : colors.textSecondary}
                    />
                    <Text style={styles.optionText}>{presetLabel(preset)}</Text>
                  </Pressable>
                );
              })}
              <Text style={styles.cardLabel}>{strings.playCacheWarmTitle}</Text>
              {[0, 1, 2].map((n) => {
                const selected = cacheCfg?.warmMax === n;
                return (
                  <Pressable
                    key={`warm-${n}`}
                    onPress={() => applyCache({ warmMax: n })}
                    style={styles.option}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                  >
                    <Icon
                      name={selected ? 'radio-button-on' : 'radio-button-off'}
                      size={22}
                      color={selected ? colors.text : colors.textSecondary}
                    />
                    <Text style={styles.optionText}>{warmLabel(n)}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.card}>
              <View style={styles.toggleRow}>
                <View style={styles.toggleText}>
                  <Text style={styles.toggleLabel}>{strings.playCacheAutoClearTitle}</Text>
                  <Text style={styles.note}>
                    {cacheCfg?.autoClearOnExit
                      ? strings.playCacheAutoClearOn
                      : strings.playCacheAutoClearOff}
                  </Text>
                </View>
                <Switch
                  value={cacheCfg?.autoClearOnExit ?? true}
                  onValueChange={(next) => applyCache({ autoClearOnExit: next })}
                  accessibilityLabel={strings.playCacheAutoClearTitle}
                />
              </View>
              {cacheCfg && !cacheCfg.autoClearOnExit ? (
                <Text style={styles.warn}>{strings.playCacheAutoClearOff}</Text>
              ) : null}
            </View>
            <View style={styles.card}>
              <Text style={styles.cardLabel}>{strings.playCacheSizeLabel}</Text>
              <Text style={styles.total}>{formatBytes(tempBytes)}</Text>
              <Text style={styles.note}>{strings.playCacheInUseNote}</Text>
              <Pressable onPress={clearNow} style={styles.clearBtn} accessibilityRole="button">
                <Text style={styles.clearText}>{strings.playCacheClearNow}</Text>
              </Pressable>
            </View>
            {breakdown ? (
              <View style={styles.card}>
                <Text style={styles.cardLabel}>{strings.externalStorageInternalTitle}</Text>
                <Text style={styles.total}>{formatBytes(breakdown.internalBytes)}</Text>
                <Text style={styles.cardLabel}>{strings.externalStorageExternalTitle}</Text>
                <Text style={styles.total}>{formatBytes(breakdown.externalBytes)}</Text>
                {!breakdown.externalReachable && breakdown.externalRootUri ? (
                  <Text style={styles.warn}>{strings.externalStorageUnreachable}</Text>
                ) : null}
              </View>
            ) : null}
          </>
        )}

        <Text style={styles.sectionTitle}>{strings.spaceTop10}</Text>
        <View style={styles.card}>
          {usage.top.length === 0 ? <Text style={styles.note}>{strings.spaceMeasuring}</Text> : null}
          {usage.top.map((v) => {
            const title = displayVideoName(v.custom_name ?? v.filename);
            return (
              <View key={v.id} style={styles.topRow}>
                <Pressable
                  style={styles.topMain}
                  onPress={() => router.push(`/feed/${v.folder_id}?startVideoId=${v.id}`)}
                  accessibilityRole="button"
                  accessibilityLabel={title}
                >
                  <Text style={styles.topName} numberOfLines={1} ellipsizeMode="middle">
                    {title}
                  </Text>
                  <Text style={styles.topMeta} numberOfLines={1}>
                    {nameOf(v.folder_id)} · {formatBytes(v.size_bytes ?? 0)}
                  </Text>
                </Pressable>
                <Pressable
                  style={styles.trash}
                  onPress={() => confirmDelete(v.id, title)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={strings.deleteFromDeviceTitle}
                >
                  <Icon name="trash-outline" size={20} color={colors.danger} />
                </Pressable>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, marginBottom: spacing.md },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: fontSizes.xl, includeFontPadding: false },
  content: { padding: spacing.md, paddingBottom: spacing.xxl, gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg, gap: spacing.sm, ...softShadow },
  cardLabel: { color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: fontSizes.sm },
  total: { direction: 'ltr', textAlign: 'left', color: colors.text, fontFamily: fonts.bold, fontSize: 30, fontVariant: ['tabular-nums'] },
  bar: { direction: 'ltr', flexDirection: 'row', height: 14, borderRadius: 999, overflow: 'hidden', backgroundColor: colors.elevated, marginVertical: spacing.sm },
  note: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.sm },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legendName: { flex: 1, color: colors.text, fontFamily: fonts.semiBold, fontSize: fontSizes.sm },
  legendSize: { direction: 'ltr', color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: fontSizes.sm, fontVariant: ['tabular-nums'] },
  sectionTitle: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: fontSizes.sm, marginTop: spacing.sm },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 52 },
  topMain: { flex: 1, gap: 2 },
  topName: { color: colors.text, fontFamily: fonts.semiBold, fontSize: fontSizes.md },
  topMeta: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.xs },
  trash: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  optionText: { flex: 1, color: colors.text, fontFamily: fonts.regular, fontSize: fontSizes.md },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  toggleText: { flex: 1, gap: 2 },
  toggleLabel: { color: colors.text, fontFamily: fonts.semiBold, fontSize: fontSizes.md },
  warn: { color: tints.amber, fontFamily: fonts.semiBold, fontSize: fontSizes.sm },
  clearBtn: {
    backgroundColor: colors.elevated,
    borderRadius: radius.pill,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  clearText: { color: colors.text, fontFamily: fonts.semiBold, fontSize: fontSizes.md },
});

function presetLabel(preset: PlaybackWindowBounds): string {
  if (preset.before === 0 && preset.after === 0) {
    return strings.playCachePresetTiny;
  }
  if (preset.before === 1 && preset.after === 1) {
    return strings.playCachePresetFast;
  }
  return strings.playCachePresetBalanced;
}

function warmLabel(n: number): string {
  if (n === 0) {
    return strings.playCacheWarmOff;
  }
  return n === 1 ? strings.playCacheWarmOne : strings.playCacheWarmTwo;
}
