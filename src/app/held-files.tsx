import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { appAlert } from '@/ui/appDialog';
import { useDecoyStore } from '@/state/decoyStore';
import { useUiStore } from '@/state/uiStore';
import {
  deleteHeldForReview,
  listHeldForReview,
  type HeldDeleteOutcome,
  type HeldReviewEntry,
} from '@/services/originalHold';
import { isDeletable, needsStrongConfirm, type HeldState } from '@/domain/heldReview';
import { formatBytes } from '@/domain/spaceAnalyzer';
import { formatDateTimeArabic } from '@/domain/timestamp';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';

/**
 * 8.0.0 — "الملفات الأصلية المحفوظة": the originals that encrypt/decrypt
 * parked. The user reviews them and deletes the ones they choose. Nothing is
 * deleted automatically and every delete is re-judged from fresh state and
 * proven by the service (services/originalHold.deleteHeldForReview).
 */
const STATE_TEXT: Record<HeldState, string> = {
  replaced: strings.heldStateReplaced,
  'no-video': strings.heldStateNoVideo,
  'in-trash': strings.heldStateInTrash,
  'only-copy': strings.heldStateOnlyCopy,
  'in-use': strings.heldStateInUse,
  unverifiable: strings.heldStateUnverifiable,
};

export default function HeldFilesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const showToast = useUiStore((s) => s.showToast);
  const [loaded, setItems] = useState<HeldReviewEntry[]>([]);
  const [busyUri, setBusyUri] = useState<string | null>(null);
  const [bulk, setBulk] = useState(false);
  // A decoy session never sees (or touches) the real private files.
  const decoy = useDecoyStore((st) => st.active); // reactive: a session switch re-renders at once

  const items = decoy ? [] : loaded; // never render real files in a decoy session

  const load = useCallback(async () => {
    setItems(decoy ? [] : await listHeldForReview());
  }, [decoy]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const working = busyUri !== null || bulk;

  const deleteOne = (item: HeldReviewEntry) => {
    const strong = needsStrongConfirm(item.state);
    const size = formatBytes(item.sizeBytes);
    appAlert(
      strong ? strings.heldDeleteNoVideoTitle : strings.heldDeleteTitle,
      strong ? strings.heldDeleteNoVideoBody(size) : strings.heldDeleteBody(size),
      [
        { text: strings.cancel, style: 'cancel' },
        {
          text: strings.heldDelete,
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusyUri(item.uri);
              const outcome: HeldDeleteOutcome = await deleteHeldForReview(item.uri, {
                confirmedNoVideo: strong,
              });
              setBusyUri(null);
              if (outcome === 'deleted') {
                showToast(strings.heldDeletedToast(1, 0));
              } else if (outcome === 'busy') {
                showToast(strings.heldBusyToast);
              } else {
                showToast(strings.heldKeptToast);
              }
              await load();
            })();
          },
        },
      ],
    );
  };

  const safe = items.filter((i) => i.state === 'replaced');
  const safeBytes = safe.reduce((n, i) => n + i.sizeBytes, 0);

  const deleteAllSafe = () => {
    appAlert(
      strings.heldDeleteAllTitle,
      strings.heldDeleteAllBody(safe.length, formatBytes(safeBytes)),
      [
        { text: strings.cancel, style: 'cancel' },
        {
          text: strings.heldDelete,
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBulk(true);
              let deleted = 0;
              let kept = 0;
              for (const item of safe) {
                // one at a time, each proven on its own; "no-video" is never in this set
                const outcome = await deleteHeldForReview(item.uri);
                if (outcome === 'deleted') {
                  deleted += 1;
                } else {
                  kept += 1;
                  if (outcome === 'busy') {
                    break;
                  }
                }
              }
              setBulk(false);
              showToast(strings.heldDeletedToast(deleted, kept));
              await load();
            })();
          },
        },
      ],
    );
  };

  const total = items.reduce((n, i) => n + i.sizeBytes, 0);

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.headerRow}>
        <Pressable onPress={() => router.back()} style={styles.backButton} hitSlop={10} accessibilityLabel={strings.back}>
          <Icon name="chevron-forward" size={28} color={colors.text} />
        </Pressable>
        <View style={styles.headerInfo}>
          <Text style={styles.title} numberOfLines={1}>
            {strings.heldFilesTitle}
          </Text>
          <Text style={styles.subtitle}>{strings.heldFilesTotal(items.length, formatBytes(total))}</Text>
        </View>
        <Icon name="archive-outline" size={22} color={colors.textSecondary} />
      </View>
      <Text style={styles.intro}>{strings.heldFilesIntro}</Text>
      {items.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Icon name="checkmark-circle-outline" size={48} color={colors.textSecondary} />
          <Text style={styles.emptyText}>{strings.heldFilesEmpty}</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.listWrap}>
          {safe.length > 0 ? (
            <Pressable
              style={[styles.bulkButton, working && styles.disabled]}
              disabled={working}
              onPress={deleteAllSafe}
              accessibilityLabel={strings.heldDeleteAllSafe(safe.length)}
            >
              {bulk ? <ActivityIndicator color={colors.danger} /> : null}
              <Text style={styles.bulkText}>
                {bulk ? strings.heldChecking : strings.heldDeleteAllSafe(safe.length)}
              </Text>
            </Pressable>
          ) : null}
          {items.map((item) => (
            <View key={item.uri} style={styles.row}>
              <Text style={styles.name} numberOfLines={1}>
                {item.videoName ?? item.filename}
              </Text>
              <Text style={styles.meta}>
                {formatBytes(item.sizeBytes)} · {formatDateTimeArabic(item.heldAt)}
              </Text>
              <Text style={styles.state}>{STATE_TEXT[item.state]}</Text>
              {isDeletable(item.state) ? (
                <Pressable
                  style={[styles.deleteButton, working && styles.disabled]}
                  disabled={working}
                  onPress={() => deleteOne(item)}
                  accessibilityLabel={strings.heldDelete}
                >
                  {busyUri === item.uri ? <ActivityIndicator color={colors.danger} /> : null}
                  <Text style={styles.deleteText}>
                    {busyUri === item.uri ? strings.heldChecking : strings.heldDelete}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  backButton: {
    width: hitTarget,
    height: hitTarget,
    marginStart: -spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerInfo: { flex: 1 },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: fontSizes.xl, includeFontPadding: false },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    includeFontPadding: false,
  },
  intro: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
    textAlign: 'auto',
    writingDirection: 'rtl',
    lineHeight: fontSizes.sm * 1.5,
  },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  emptyText: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.md },
  listWrap: { padding: spacing.sm, paddingBottom: spacing.xxl, gap: spacing.sm },
  row: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    gap: spacing.xs,
  },
  name: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
    textAlign: 'auto',
    writingDirection: 'rtl',
  },
  meta: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.sm, direction: 'ltr' },
  state: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.sm,
    textAlign: 'auto',
    writingDirection: 'rtl',
    lineHeight: fontSizes.sm * 1.5,
  },
  deleteButton: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignSelf: 'flex-start',
    alignItems: 'center',
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.danger,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginTop: spacing.xs,
  },
  deleteText: { color: colors.danger, fontFamily: fonts.bold, fontSize: fontSizes.sm },
  bulkButton: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.danger,
    padding: spacing.md,
  },
  bulkText: { color: colors.danger, fontFamily: fonts.bold, fontSize: fontSizes.md },
  disabled: { opacity: 0.5 },
});
