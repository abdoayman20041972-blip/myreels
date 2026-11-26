import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { appAlert } from '@/ui/appDialog';
import { useLibraryStore } from '@/state/libraryStore';
import { isDecoySession } from '@/state/decoyStore';
import { useUiStore } from '@/state/uiStore';
import { deleteForever, emptyTrash, listTrash, restoreFromTrash } from '@/services/trash';
import { trashDaysLeft, type TrashItem } from '@/domain/trash';
import { formatBytes } from '@/domain/spaceAnalyzer';
import { displayVideoName } from '@/domain/displayName';
import { colors, fonts, fontSizes, radius, softShadow, spacing } from '@/ui/theme';

/** In-app trash (prompt 3.1): list with days left, restore, delete forever, empty. */
export default function TrashScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const showToast = useUiStore((s) => s.showToast);
  const [items, setItems] = useState<TrashItem[] | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const reload = useCallback(async () => {
    const all = await listTrash();
    // Prompt 5: a decoy session only sees trash of videos it can see.
    const known = useLibraryStore.getState().videos;
    setItems(isDecoySession() ? all.filter((i) => known.has(i.video_id)) : all);
    setNow(Date.now());
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const restore = (item: TrashItem): void => {
    void restoreFromTrash(item).then((outcome) => {
      showToast(outcome === 'ok' ? strings.trashRestoredToast : strings.trashFailedToast);
      void reload();
    });
  };

  const removeForever = (item: TrashItem): void => {
    appAlert(strings.trashDeleteForeverTitle, strings.trashDeleteForeverBody, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.delete,
        style: 'destructive',
        onPress: () => {
          void deleteForever(item).then(() => reload());
        },
      },
    ]);
  };

  const confirmEmpty = (): void => {
    appAlert(strings.trashEmptyTitle, strings.trashEmptyBody, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.trashEmpty,
        style: 'destructive',
        onPress: () => {
          // A decoy session empties ONLY what it can see (never the hidden trash).
          const run = isDecoySession()
            ? Promise.all((items ?? []).map((i) => deleteForever(i)))
            : emptyTrash();
          void run.then(() => reload());
        },
      },
    ]);
  };

  const list = items ?? [];

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.back}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={strings.backToSettings}
        >
          <Icon name="chevron-forward" size={26} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>{strings.trashTitle}</Text>
        {list.length > 0 ? (
          <Pressable onPress={confirmEmpty} style={styles.emptyBtn} accessibilityRole="button">
            <Text style={styles.emptyText}>{strings.trashEmpty}</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.note}>{strings.trashNote}</Text>
        {items !== null && list.length === 0 ? (
          <Text style={styles.note}>{strings.trashEmptyState}</Text>
        ) : null}
        {list.map((item) => {
          const title = displayVideoName(item.filename);
          const days = trashDaysLeft(item.deleted_at, now);
          return (
            <View key={item.video_id} style={styles.card}>
              <Text style={styles.name} numberOfLines={1} ellipsizeMode="middle">
                {title}
              </Text>
              <Text style={styles.meta}>
                {strings.trashDaysLeft.replace('%1', String(days))}
                {item.size_bytes ? ` · ${formatBytes(item.size_bytes)}` : ''}
              </Text>
              <View style={styles.actions}>
                <Pressable
                  style={styles.action}
                  onPress={() => restore(item)}
                  accessibilityRole="button"
                >
                  <Icon name="arrow-undo-outline" size={18} color={colors.text} />
                  <Text style={styles.actionText}>{strings.trashRestore}</Text>
                </Pressable>
                <Pressable
                  style={styles.action}
                  onPress={() => removeForever(item)}
                  accessibilityRole="button"
                >
                  <Icon name="trash-outline" size={18} color={colors.danger} />
                  <Text style={[styles.actionText, { color: colors.danger }]}>
                    {strings.trashDeleteForever}
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
    includeFontPadding: false,
  },
  emptyBtn: { paddingHorizontal: spacing.md, minHeight: 40, justifyContent: 'center' },
  emptyText: { color: colors.danger, fontFamily: fonts.bold, fontSize: fontSizes.sm },
  content: { padding: spacing.md, paddingBottom: spacing.xxl, gap: spacing.md },
  note: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.sm },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.lg,
    gap: spacing.sm,
    ...softShadow,
  },
  name: { color: colors.text, fontFamily: fonts.semiBold, fontSize: fontSizes.md },
  meta: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.xs },
  actions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xs },
  action: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 40 },
  actionText: { color: colors.text, fontFamily: fonts.semiBold, fontSize: fontSizes.sm },
});
