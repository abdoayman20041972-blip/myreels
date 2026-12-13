import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { appAlert } from '@/ui/appDialog';
import { useUiStore } from '@/state/uiStore';
import { useLibraryStore } from '@/state/libraryStore';
import { deleteVideosCounted } from '@/services/videoDelete';
import { deleteToastText } from '@/domain/deleteToast';
import { deleteToastStrings } from '@/ui/deleteToastStrings';
import { startDuplicateScan, type ScanHandle, type ScanProgress } from '@/services/duplicateScan';
import { extraIds, type DuplicateGroup } from '@/domain/duplicates';
import { pluralizeCount } from '@/domain/arabicPlural';
import { formatBytes } from '@/domain/spaceAnalyzer';
import { displayVideoName } from '@/domain/displayName';
import { colors, fonts, fontSizes, radius, softShadow, spacing } from '@/ui/theme';

/** Duplicate finder (prompt 3.2): background scan, groups, one-tap cleanup via the trash. */
export default function DuplicatesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const showToast = useUiStore((s) => s.showToast);
  const folders = useLibraryStore((s) => s.folders);
  const handle = useRef<ScanHandle | null>(null);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [running, setRunning] = useState(false);
  const [groups, setGroups] = useState<DuplicateGroup[] | null>(null);
  const [stopped, setStopped] = useState(false);
  // 8.2.0 — how many files the scan could not read (they were not compared).
  const [unreadable, setUnreadable] = useState(0);

  useEffect(() => () => handle.current?.cancel(), []);

  const start = (): void => {
    setGroups(null);
    setStopped(false);
    setRunning(true);
    setUnreadable(0);
    handle.current = startDuplicateScan(setProgress, (found, cancelled, unreadableCount) => {
      setGroups(found);
      setUnreadable(unreadableCount);
      setStopped(cancelled);
      setRunning(false);
      setProgress(null);
    });
  };

  const setKeep = (key: string, keepId: string): void => {
    setGroups((cur) => cur?.map((g) => (g.key === key ? { ...g, keepId } : g)) ?? null);
  };

  const cleanup = (targets: DuplicateGroup[]): void => {
    const ids = targets.flatMap(extraIds);
    if (ids.length === 0) {
      return;
    }
    appAlert(strings.dupDeleteTitle, strings.dupDeleteBody.replace('%1', pluralizeCount(ids.length, strings.videosCountForms)), [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.dupDeleteExtras,
        style: 'destructive',
        onPress: () => {
          void deleteVideosCounted(ids).then((result) => {
            showToast(deleteToastText(result, deleteToastStrings));
            if (result.outcome === 'ok') {
              const gone = new Set(ids);
              setGroups(
                (cur) =>
                  cur
                    ?.map((g) => ({ ...g, videos: g.videos.filter((x) => !gone.has(x.id)) }))
                    .filter((g) => g.videos.length > 1) ?? null,
              );
            }
          });
        },
      },
    ]);
  };

  const pct = progress && progress.total > 0 ? progress.done / progress.total : 0;

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.back} hitSlop={10} accessibilityRole="button" accessibilityLabel={strings.backToSettings}>
          <Icon name="chevron-forward" size={26} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>{strings.dupTitle}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.note}>{strings.dupNote}</Text>
        {running ? (
          <View style={styles.card}>
            <Text style={styles.name}>
              {strings.dupScanning} {progress ? `${progress.done}/${progress.total}` : ''}
            </Text>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.round(pct * 100)}%` }]} />
            </View>
            <Pressable style={styles.btn} onPress={() => handle.current?.cancel()} accessibilityRole="button">
              <Text style={styles.btnText}>{strings.dupStop}</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable style={styles.primary} onPress={start} accessibilityRole="button">
            <Text style={styles.primaryText}>{groups === null ? strings.dupStart : strings.dupRescan}</Text>
          </Pressable>
        )}
        {stopped ? <Text style={styles.note}>{strings.dupStopped}</Text> : null}
        {unreadable > 0 ? (
          <Text style={styles.note}>
            {strings.dupUnreadable.replace('%1', String(unreadable))}
          </Text>
        ) : null}
        {groups !== null && groups.length === 0 && !running ? (
          <Text style={styles.note}>{strings.dupNone}</Text>
        ) : null}
        {groups !== null && groups.length > 1 ? (
          <Pressable style={styles.btn} onPress={() => cleanup(groups)} accessibilityRole="button">
            <Text style={[styles.btnText, { color: colors.danger }]}>{strings.dupDeleteAll}</Text>
          </Pressable>
        ) : null}
        {groups?.map((g) => (
          <View key={g.key} style={styles.card}>
            <Text style={styles.meta}>
              {pluralizeCount(g.videos.length, strings.dupCopiesForms)} · {formatBytes(g.videos[0].size_bytes ?? 0)}
            </Text>
            {g.videos.map((v) => {
              const keep = v.id === g.keepId;
              return (
                <View key={v.id} style={styles.row}>
                  <Pressable
                    onPress={() => setKeep(g.key, v.id)}
                    hitSlop={8}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: keep }}
                  >
                    <Icon name={keep ? 'radio-button-on' : 'radio-button-off'} size={22} color={keep ? colors.text : colors.textSecondary} />
                  </Pressable>
                  {/* Tapping the video itself opens it so he can check by eye
                      whether it is really a duplicate. Opening never changes
                      the keep/delete choice. */}
                  <Pressable
                    style={[styles.rowMain, styles.rowOpen]}
                    onPress={() => router.push(`/feed/${v.folder_id}?startVideoId=${v.id}`)}
                    accessibilityRole="button"
                    accessibilityLabel={displayVideoName(v.custom_name ?? v.filename)}
                  >
                    <View style={styles.rowMain}>
                      <Text style={styles.name} numberOfLines={1} ellipsizeMode="middle">
                        {displayVideoName(v.custom_name ?? v.filename)}
                      </Text>
                      <Text style={styles.meta} numberOfLines={1}>
                        {folders.get(v.folder_id)?.display_name ?? strings.unsorted} · {keep ? strings.dupKeep : strings.dupWillDelete}
                      </Text>
                    </View>
                    <Icon name="play-circle-outline" size={26} color={colors.textSecondary} />
                  </Pressable>
                </View>
              );
            })}
            <Pressable style={styles.btn} onPress={() => cleanup([g])} accessibilityRole="button">
              <Text style={[styles.btnText, { color: colors.danger }]}>{strings.dupDeleteExtras}</Text>
            </Pressable>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, marginBottom: spacing.md },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: colors.text, fontFamily: fonts.bold, fontSize: fontSizes.xl, includeFontPadding: false },
  content: { padding: spacing.md, paddingBottom: spacing.xxl, gap: spacing.md },
  note: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg, gap: spacing.sm, ...softShadow },
  name: { color: colors.text, fontFamily: fonts.semiBold, fontSize: fontSizes.md },
  meta: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.xs },
  track: { height: 8, borderRadius: 999, backgroundColor: colors.elevated, overflow: 'hidden', direction: 'ltr' },
  fill: { height: 8, backgroundColor: colors.accent },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 },
  rowMain: { flex: 1, gap: 2 },
  rowOpen: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 },
  btn: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: colors.text, fontFamily: fonts.bold, fontSize: fontSizes.sm },
  primary: { minHeight: 48, borderRadius: radius.card, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: colors.onInk, fontFamily: fonts.bold, fontSize: fontSizes.md },
});
