import { useCallback, useEffect, useRef } from 'react';
import { AppState, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShareInStore } from '@/state/shareInStore';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, hitTarget, radius, spacing } from '@/ui/theme';

/**
 * v5.4 — the share-in PAGE (opaque, full screen). The native bottom card
 * (ShareReceiverActivity, plugins/share-intent.js) already showed the
 * host + «تنزيل» over the sharing app; pressing it hands the raw text here
 * as myreels://share-in?go=1 — the store starts the download immediately
 * and this page confirms for a blink (≤300 ms) before handing the screen
 * back to the sharing app.
 *
 * It is also the fallback page for a plain myreels://share-in?text=… deep
 * link (no card press): the full card UI with the button, the idle
 * auto-dismiss and the no-link path.
 *
 * Exit everywhere = close + land on the app home + BackHandler.exitApp()
 * (native moveTaskToBack): the user keeps scrolling Instagram while the
 * queue downloads, and the local notifications
 * (services/downloadNotifications) report the outcome — including
 * heads-up failure banners — right there.
 */

/** Auto-hide when the user simply keeps scrolling their app. */
const IDLE_DISMISS_MS = 25_000;
/** How long the «أُضيف إلى الطابور» confirmation lingers before the exit. */
const ADDED_LINGER_MS = 1_100;
/** v5.4 — a go=1 handoff (card press) skips the linger: back to the
 * sharing app almost instantly, the notification carries the outcome. */
const HANDOFF_EXIT_MS = 300;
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
  // v5.6 — the card follows the USER'S accent (it was pinned to the
  // hardcoded default red before).
  const accent = useAccent();
  const visible = useShareInStore((s) => s.visible);
  const urls = useShareInStore((s) => s.urls);
  const boundIds = useShareInStore((s) => s.boundIds);
  const handoff = useShareInStore((s) => s.handoff);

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

  // v5.3.1 — the user left the page WITHOUT acting (home / launcher /
  // recents) and came back: drop the stale session and land on the app
  // home. No moveTaskToBack — they came here on purpose. Refs keep the
  // listener subscribed once.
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

  // Hardware BACK dismisses the page — never the queue.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      exit();
      return true;
    });
    return () => sub.remove();
  }, [exit]);

  // Idle auto-dismiss: the page never camps on the sharing app forever.
  useEffect(() => {
    if (!visible || started || urls.length === 0) {
      return undefined;
    }
    const t = setTimeout(exit, IDLE_DISMISS_MS);
    return () => clearTimeout(t);
  }, [visible, started, urls.length, exit]);

  // Started (card press / the press here / the auto-download setting):
  // confirm briefly, then hand the screen back to the sharing app. A go=1
  // handoff (the user already chose on the native card) barely lingers.
  useEffect(() => {
    if (!visible || !started) {
      return undefined;
    }
    const t = setTimeout(exit, handoff ? HANDOFF_EXIT_MS : ADDED_LINGER_MS);
    return () => clearTimeout(t);
  }, [visible, started, handoff, exit]);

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
          <View style={[styles.iconBadge, { backgroundColor: accent }]}>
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
            style={[styles.primary, { backgroundColor: accent }]}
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
  // v5.4 — the window is a normal OPAQUE window: the page sits on the
  // Stack's contentStyle background (colors.background). Touches on the
  // empty area dismiss the card-shaped pill.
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
