import { useEffect, useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { formatSpeed } from '@/domain/downloadPlan';
import { useDownloadQueueStore } from '@/state/downloadQueueStore';
import { useLockStore } from '@/state/lockStore';
import { useShareInStore } from '@/state/shareInStore';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { absoluteFill, colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';

/**
 * v5.1 — the share-in card. Rendered at the app root BELOW the app-lock
 * gate: while the phone is locked the lock screen covers it, and the share
 * is replayed the moment the user unlocks. One big «تنزيل» button, live
 * progress, cancel — no need to walk into the download center.
 */
export function ShareInOverlay(): React.JSX.Element | null {
  const visible = useShareInStore((s) => s.visible);
  const urls = useShareInStore((s) => s.urls);
  const boundIds = useShareInStore((s) => s.boundIds);
  const locked = useLockStore((s) => s.locked);

  // Shares that arrived while locked are replayed on unlock.
  useEffect(() => {
    if (!locked) {
      useShareInStore.getState().releasePending();
    }
  }, [locked]);

  const allItems = useDownloadQueueStore((s) => s.items);
  const bound = useMemo(
    () => allItems.filter((i) => boundIds.includes(i.id)),
    [allItems, boundIds],
  );

  const started = bound.length > 0;
  const settled =
    started && bound.every((i) => i.status === 'done' || i.status === 'failed' || i.status === 'cancelled');
  const doneCount = bound.filter((i) => i.status === 'done').length;
  const failedCount = bound.filter((i) => i.status === 'failed').length;
  const activeItem = bound.find((i) => i.status === 'downloading');

  // A fully successful batch closes itself; failures stay for a retry.
  useEffect(() => {
    if (!visible || !settled || failedCount > 0) {
      return undefined;
    }
    const t = setTimeout(() => useShareInStore.getState().close(), 2000);
    return () => clearTimeout(t);
  }, [visible, settled, failedCount]);

  if (!visible) {
    return null;
  }

  const cancelBound = () => {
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

  const shownUrls = urls.slice(0, 3);

  return (
    <View style={styles.scrim}>
      <View style={styles.card}>
        <View style={styles.titleRow}>
          <Icon name="download-outline" size={22} color={colors.accent} />
          <Text style={styles.title}>{strings.shareInTitle}</Text>
        </View>

        {urls.length === 0 ? (
          <Text style={styles.body}>{strings.shareInNoLink}</Text>
        ) : (
          <>
            {shownUrls.map((u) => (
              <Text key={u} style={styles.url} numberOfLines={2}>
                {u}
              </Text>
            ))}
            {urls.length > shownUrls.length ? (
              <Text style={styles.body}>{strings.shareInMoreUrls.replace('%1', String(urls.length - shownUrls.length))}</Text>
            ) : null}

            {started ? (
              <View style={styles.progressBlock}>
                {activeItem ? (
                  <View style={styles.progressRow}>
                    <ActivityIndicator size="small" color={colors.accent} />
                    <Text style={styles.progressText}>
                      {activeItem.progress != null
                        ? `${strings.shareInDownloading} ${Math.round(activeItem.progress * 100)}%${
                            activeItem.speedBps != null ? ` · ${formatSpeed(activeItem.speedBps)}` : ''
                          }`
                        : strings.shareInDownloading}
                    </Text>
                  </View>
                ) : null}
                <Text style={styles.body}>
                  {strings.shareInProgressOf.replace('%1', String(doneCount)).replace('%2', String(bound.length))}
                </Text>
                {failedCount > 0 && settled ? (
                  <Text style={styles.failed}>
                    {strings.shareInFailed.replace('%1', String(failedCount))}
                  </Text>
                ) : null}
                {settled && doneCount > 0 && failedCount === 0 ? (
                  <Text style={styles.done}>{strings.shareInDone}</Text>
                ) : null}
              </View>
            ) : null}
          </>
        )}

        <View style={styles.actions}>
          {!started && urls.length > 0 ? (
            <Pressable style={styles.primary} onPress={() => useShareInStore.getState().start()}>
              <Icon name="download-outline" size={20} color={colors.text} />
              <Text style={styles.primaryText}>{strings.shareInDownload}</Text>
            </Pressable>
          ) : null}
          {started && !settled ? (
            <Pressable style={styles.secondary} onPress={cancelBound}>
              <Text style={styles.secondaryText}>{strings.shareInCancel}</Text>
            </Pressable>
          ) : null}
          {settled && (failedCount > 0 || doneCount > 0) ? (
            <Pressable style={styles.secondary} onPress={retryFailed}>
              <Text style={styles.secondaryText}>{strings.queueRetryItemLabel}</Text>
            </Pressable>
          ) : null}
          <Pressable style={styles.secondary} onPress={() => useShareInStore.getState().close()}>
            <Text style={styles.secondaryText}>
              {settled && failedCount === 0 && doneCount > 0 ? strings.shareInClose : strings.shareInCancel}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    ...absoluteFill,
    zIndex: 900,
    elevation: 900,
    backgroundColor: colors.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  card: {
    width: '100%',
    backgroundColor: colors.elevated,
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
    flex: 1,
    textAlign: 'right',
  },
  body: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    lineHeight: 18,
    textAlign: 'right',
  },
  url: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  progressBlock: {
    gap: spacing.xs,
    paddingTop: spacing.xs,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  progressText: {
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    textAlign: 'left',
    writingDirection: 'ltr',
    flex: 1,
  },
  done: {
    color: colors.success,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    textAlign: 'right',
  },
  failed: {
    color: colors.accent,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    textAlign: 'right',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  primary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.accent,
    borderRadius: radius.card,
    minHeight: hitTarget,
    paddingHorizontal: spacing.xl,
    flex: 1,
  },
  primaryText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
  secondary: {
    alignItems: 'center',
    justifyContent: 'center',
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
