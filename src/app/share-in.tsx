import { useEffect, useMemo } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatSpeed } from '@/domain/downloadPlan';
import { useDownloadQueueStore, type QueueItem } from '@/state/downloadQueueStore';
import { useShareInStore } from '@/state/shareInStore';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';

/**
 * v5.1.1 — the share-in PAGE. When the user picks My Reels in another
 * app's share sheet, Android foregrounds this app (singleTask) and this
 * full screen opens: the shared link(s), one big download button and live
 * per-item progress. The user can head straight back to Instagram — the
 * queue keeps downloading, and a local notification reports failure or
 * success while they are there (services/downloadNotifications.ts).
 *
 * Shares that arrive while the app is locked are stashed by the store and
 * replayed here the moment the user unlocks.
 */
export default function ShareInRoute(): React.JSX.Element {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const visible = useShareInStore((s) => s.visible);
  const urls = useShareInStore((s) => s.urls);
  const boundIds = useShareInStore((s) => s.boundIds);

  const allItems = useDownloadQueueStore((s) => s.items);
  const bound = useMemo(
    () => allItems.filter((i) => boundIds.includes(i.id)),
    [allItems, boundIds],
  );

  const started = bound.length > 0;
  const settled =
    started &&
    bound.every((i) => i.status === 'done' || i.status === 'failed' || i.status === 'cancelled');
  const doneCount = bound.filter((i) => i.status === 'done').length;
  const failedCount = bound.filter((i) => i.status === 'failed').length;
  const activeCount = bound.filter(
    (i) => i.status === 'downloading' || i.status === 'queued',
  ).length;

  const goHome = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  // A fully successful batch waves the user goodbye; failures stay for a
  // retry (and the failure notification has already fired if relevant).
  useEffect(() => {
    if (!visible || !settled || failedCount > 0 || activeCount > 0) {
      return undefined;
    }
    const t = setTimeout(() => {
      useShareInStore.getState().close();
      goHome();
    }, 2000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, settled, failedCount, activeCount]);

  const cancelAll = () => {
    for (const item of bound) {
      if (item.status === 'queued' || item.status === 'downloading') {
        useDownloadQueueStore.getState().cancelItem(item.id);
      }
    }
  };

  const retryFailed = () => {
    for (const item of bound) {
      if (item.status === 'failed' || item.status === 'cancelled') {
        useDownloadQueueStore.getState().retryItem(item.id);
      }
    }
  };

  const hasShare = visible && urls.length > 0;

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.headerRow}>
        <Pressable
          onPress={goHome}
          style={styles.backButton}
          hitSlop={10}
          accessibilityLabel={strings.shareInClose}
        >
          <Icon name="chevron-back" size={28} color={colors.text} />
        </Pressable>
        <View style={styles.headerInfo}>
          <Text style={styles.title} numberOfLines={1}>
            {strings.shareInTitle}
          </Text>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
      >
        {!hasShare && !started ? (
          <View style={styles.empty}>
            <Icon name="download-outline" size={56} color={colors.textSecondary} />
            <Text style={styles.emptyTitle}>{strings.shareInEmptyTitle}</Text>
            <Pressable style={styles.primary} onPress={goHome}>
              <Text style={styles.primaryText}>{strings.shareInGoHome}</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {!started ? (
              <>
                <Text style={styles.subtitle}>{strings.shareInSubtitle}</Text>
                <View style={styles.urlCard}>
                  {urls.map((u) => (
                    <View key={u} style={styles.urlRow}>
                      <Icon name="link-outline" size={16} color={colors.accent} />
                      <Text style={styles.url} numberOfLines={2}>
                        {u}
                      </Text>
                    </View>
                  ))}
                </View>
                <Pressable
                  style={styles.primary}
                  onPress={() => useShareInStore.getState().start()}
                >
                  <Icon name="download-outline" size={22} color={colors.text} />
                  <Text style={styles.primaryText}>
                    {strings.shareInDownloadN.replace('%1', String(urls.length))}
                  </Text>
                </Pressable>
              </>
            ) : (
              <View style={styles.progressCard}>
                {bound.map((item) => (
                  <QueueRow key={item.id} item={item} />
                ))}
                <Text style={styles.overall}>
                  {strings.shareInProgressOf
                    .replace('%1', String(doneCount))
                    .replace('%2', String(bound.length))}
                </Text>
                {settled && failedCount > 0 ? (
                  <Text style={styles.failed}>
                    {strings.shareInFailed.replace('%1', String(failedCount))}
                  </Text>
                ) : null}
                {settled && failedCount === 0 && doneCount > 0 ? (
                  <Text style={styles.done}>{strings.shareInDone}</Text>
                ) : null}
              </View>
            )}

            {started && !settled ? (
              <Pressable style={styles.secondary} onPress={cancelAll}>
                <Text style={styles.secondaryText}>{strings.shareInCancelAll}</Text>
              </Pressable>
            ) : null}
            {settled && failedCount > 0 ? (
              <Pressable style={styles.secondary} onPress={retryFailed}>
                <Icon name="refresh-outline" size={18} color={colors.textSecondary} />
                <Text style={styles.secondaryText}>{strings.shareInRetryFailed}</Text>
              </Pressable>
            ) : null}
            <Pressable
              style={styles.secondary}
              onPress={() => router.push('/settings/download')}
            >
              <Icon name="list-outline" size={18} color={colors.textSecondary} />
              <Text style={styles.secondaryText}>{strings.shareInOpenQueue}</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </View>
  );
}

/** One bound queue item: label + live status (speed / % / reason). */
function QueueRow({ item }: { item: QueueItem }): React.JSX.Element {
  const right = (
    <>
      <Text style={styles.itemLabel} numberOfLines={1}>
        {item.label}
      </Text>
      {item.status === 'downloading' ? (
        <Text style={styles.itemStatus} numberOfLines={1}>
          {strings.shareInDownloading}
          {item.progress != null ? ` ${Math.round(item.progress * 100)}%` : ''}
          {item.speedBps != null ? ` · ${formatSpeed(item.speedBps)}` : ''}
        </Text>
      ) : item.status === 'queued' ? (
        <Text style={styles.itemStatus}>{strings.shareInItemWaiting}</Text>
      ) : item.status === 'failed' ? (
        <Text style={styles.itemFailed} numberOfLines={2}>
          {item.error ?? strings.queueItemFailed}
        </Text>
      ) : item.status === 'cancelled' ? (
        <Text style={styles.itemStatus}>{strings.queueItemCancelled}</Text>
      ) : (
        <Text style={styles.itemDone}>{strings.queueItemDone}</Text>
      )}
    </>
  );

  return (
    <View style={styles.itemRow}>
      {item.status === 'downloading' ? (
        <ActivityIndicator size="small" color={colors.accent} />
      ) : item.status === 'done' ? (
        <Icon name="checkmark-circle-outline" size={20} color={colors.success} />
      ) : item.status === 'failed' ? (
        <Icon name="alert-circle-outline" size={20} color={colors.accent} />
      ) : (
        <Icon name="time-outline" size={20} color={colors.textSecondary} />
      )}
      <View style={styles.itemMain}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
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
    marginLeft: -spacing.md, // visually align the glyph, keep the 48dp target
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerInfo: {
    flex: 1,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
  },
  scroll: {
    flex: 1,
  },
  body: {
    paddingHorizontal: spacing.lg,
    paddingBottom: 32,
    gap: spacing.md,
  },
  empty: {
    alignItems: 'center',
    gap: spacing.md,
    paddingTop: spacing.xl * 3,
    paddingHorizontal: spacing.xl,
  },
  emptyTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
    textAlign: 'center',
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    lineHeight: 19,
    textAlign: 'right',
  },
  urlCard: {
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  urlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  url: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    flex: 1,
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  progressCard: {
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 44,
  },
  itemMain: {
    flex: 1,
    gap: 2,
  },
  itemLabel: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    textAlign: 'right',
  },
  itemStatus: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  itemFailed: {
    color: colors.accent,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    textAlign: 'right',
  },
  itemDone: {
    color: colors.success,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    textAlign: 'right',
  },
  overall: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    textAlign: 'right',
    paddingTop: spacing.xs,
  },
  failed: {
    color: colors.accent,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    textAlign: 'right',
  },
  done: {
    color: colors.success,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    textAlign: 'right',
  },
  primary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.accent,
    borderRadius: radius.card,
    minHeight: hitTarget + 8,
    paddingHorizontal: spacing.xl,
  },
  primaryText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.md,
  },
  secondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    minHeight: hitTarget,
    paddingHorizontal: spacing.lg,
  },
  secondaryText: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
});
