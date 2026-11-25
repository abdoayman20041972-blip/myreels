import { useEffect, useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { appAlert } from '@/ui/appDialog';
import { useUiStore } from '@/state/uiStore';
import { useLibraryStore } from '@/state/libraryStore';
import { ensureVideoSizes } from '@/services/videoSizes';
import { deleteVideosFromDevice } from '@/services/videoDelete';
import { computeSpaceUsage, formatBytes } from '@/domain/spaceAnalyzer';
import { displayVideoName } from '@/domain/displayName';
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
          void deleteVideosFromDevice([id]).then((outcome) => {
            showToast(
              outcome === 'ok'
                ? strings.deleteDoneToast
                : outcome === 'denied'
                  ? strings.deleteDeniedToast
                  : strings.deleteFailedToast,
            );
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
});
