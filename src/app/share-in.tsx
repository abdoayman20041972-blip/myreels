import { useCallback, useEffect, useRef } from 'react';
import { AppState, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShareInStore } from '@/state/shareInStore';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';

/**
 * v5.3 — the share-in PILL. Shares now open the app in a TRANSLUCENT window
 * (plugins/share-intent.js rewrites ACTION_SEND into a myreels://share-in
 * deep link and applies the MyReels.ShareOverlay theme), so the app the
 * user shared from (Instagram…) stays fully visible behind this route:
 * instead of a full-screen page it renders ONE floating download pill.
 *
 * تنزيل → the links join the queue, the pill waves goodbye and the whole
 * task moves BEHIND the sharing app (BackHandler.exitApp() → native
 * moveTaskToBack): the user keeps scrolling Instagram while the queue
 * downloads, and the local notifications (services/downloadNotifications)
 * report the outcome — including heads-up failure banners — right there.
 */

/** Auto-hide when the user simply keeps scrolling their app. */
const IDLE_DISMISS_MS = 25_000;
/** How long the «أُضيف إلى الطابور» confirmation lingers before the exit. */
const ADDED_LINGER_MS = 1_100;
/** A share without any link says so and leaves quietly. */
const NO_LINK_DISMISS_MS = 4_000;

function hostOf(u: string): string {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
}

export default function ShareInRoute(): React.JSX.Element | null {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const visible = useShareInStore((s) => s.visible);
  const urls = useShareInStore((s) => s.urls);
  const boundIds = useShareInStore((s) => s.boundIds);

  const started = boundIds.length > 0;

  // The exit: hide the pill, land the window on the app home (a later
  // launcher/recents resume shows the real app, not a ghost pill) and move
  // the task BEHIND the sharing app — the queue keeps downloading and the
  // settlement notification still fires.
  const exit = useCallback(() => {
    useShareInStore.getState().close();
    router.replace('/');
    BackHandler.exitApp();
  }, [router]);

  // v5.3.1 — the user left the pill WITHOUT acting (home / launcher /
  // recents) and came back: the window is the normal app again, so drop the
  // stale session and land on the app home (opaque). No moveTaskToBack —
  // they came here on purpose. Refs keep the listener subscribed once.
  const startedRef = useRef(started);
  startedRef.current = started;
  useEffect(() => {
    let wasAway = false;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') {
        wasAway = true;
        return;
      }
      if (next === 'active' && wasAway) {
        wasAway = false;
        if (!startedRef.current) {
          useShareInStore.getState().close();
          router.replace('/');
        }
      }
    });
    return () => sub.remove();
  }, [router]);

  // Stale mount (no live session): fall back to the app home silently.
  useEffect(() => {
    if (!visible) {
      router.replace('/');
    }
  }, [visible, router]);

  // Hardware BACK dismisses the pill — never the queue.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      exit();
      return true;
    });
    return () => sub.remove();
  }, [exit]);

  // Idle auto-dismiss: the pill never camps on the sharing app forever.
  useEffect(() => {
    if (!visible || started || urls.length === 0) {
      return undefined;
    }
    const t = setTimeout(exit, IDLE_DISMISS_MS);
    return () => clearTimeout(t);
  }, [visible, started, urls.length, exit]);

  // Started (press or the auto-download setting): confirm briefly, then
  // hand the screen back to the sharing app.
  useEffect(() => {
    if (!visible || !started) {
      return undefined;
    }
    const t = setTimeout(exit, ADDED_LINGER_MS);
    return () => clearTimeout(t);
  }, [visible, started, exit]);

  // Nothing downloadable in the shared text: say so and leave.
  useEffect(() => {
    if (!visible || urls.length > 0) {
      return undefined;
    }
    const t = setTimeout(exit, NO_LINK_DISMISS_MS);
    return () => clearTimeout(t);
  }, [visible, urls.length, exit]);

  // The queue keeps its own progress (queue tab + notifications); the pill
  // only needs the session state above.

  if (!visible) {
    return null;
  }

  const subtitle =
    urls.length === 0
      ? null
      : started
        ? strings.shareInPillAdded
        : `${hostOf(urls[0])}${urls.length > 1 ? ` ${strings.shareInMoreUrls.replace('%1', String(urls.length - 1))}` : ''}`;

  return (
    <Pressable style={styles.root} onPress={exit}>
      <View style={[styles.pill, { bottom: insets.bottom + spacing.xl }]}>
        <View style={styles.headerRow}>
          <View style={styles.iconBadge}>
            <Icon name="download-outline" size={20} color={colors.text} />
          </View>
          <View style={styles.headerMain}>
            <Text style={styles.title} numberOfLines={1}>
              {urls.length === 0 ? strings.shareInNoLink : strings.shareInTitle}
            </Text>
            {subtitle ? (
              <Text style={styles.subtitle} numberOfLines={2}>
                {subtitle}
              </Text>
            ) : null}
            {!started && urls.length > 0 ? (
              <Text style={styles.hint} numberOfLines={2}>
                {strings.shareInPillHint}
              </Text>
            ) : null}
          </View>
          <Pressable
            onPress={exit}
            style={styles.closeBtn}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={strings.shareInClose}
          >
            <Icon name="close" size={22} color={colors.textSecondary} />
          </Pressable>
        </View>

        {!started && urls.length > 0 ? (
          <Pressable
            style={styles.primary}
            onPress={() => useShareInStore.getState().start()}
            accessibilityRole="button"
            accessibilityLabel={strings.shareInDownload}
          >
            <Icon name="download-outline" size={20} color={colors.text} />
            <Text style={styles.primaryText}>
              {urls.length > 1
                ? strings.shareInDownloadN.replace('%1', String(urls.length))
                : strings.shareInDownload}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // v5.3 — the window itself is translucent (native overlay theme): the
  // root MUST stay paint-free so the sharing app shows through. Touches on
  // the empty area dismiss the pill.
  root: {
    flex: 1,
  },
  pill: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    backgroundColor: colors.elevated,
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
    elevation: 12,
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerMain: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    textAlign: 'right',
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    textAlign: 'right',
    writingDirection: 'ltr',
  },
  hint: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.xs,
    lineHeight: 16,
    textAlign: 'right',
  },
  closeBtn: {
    width: hitTarget,
    height: hitTarget,
    marginLeft: -spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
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
  },
  primaryText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.sm,
  },
});
