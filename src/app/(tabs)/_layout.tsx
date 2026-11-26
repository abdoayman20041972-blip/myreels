import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs } from 'expo-router';
import { Icon, type IconName } from '@/ui/Icon';
import { unseenBadgeLabel, useLibraryStore } from '@/state/libraryStore';
import { useUiStore } from '@/state/uiStore';
import { hapticSelect } from '@/ui/haptics';
import { useKeyboardHeight } from '@/ui/useKeyboardHeight';
import { strings } from '@/ui/strings.ar';
import { useAccent, withAlpha } from '@/ui/useAccent';
import { NAV_BOTTOM_GAP, isNavVisible } from '@/domain/playerChrome';
import { colors, fonts, fontSizes, radius, softShadow, spacing } from '@/ui/theme';

/** The tabBar prop's first parameter, straight from Tabs itself (expo-router
 * does not re-export its BottomTabBarProps publicly). It carries state /
 * descriptors / insets / navigateToTab — everything the bar needs. */
type TabBarFn = NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>;
type CustomTabBarProps = Parameters<TabBarFn>[0];

/**
 * Tab bar — v6.8 EDGE-TO-EDGE MERGE.
 *
 * v6.2 floated the bar (pill + margins) — which left the gesture-bar zone
 * below it reading as a SECOND, separate black strip stacked under the app's
 * own bar. v6.8 docks ONE continuous surface: full-width, hairline top edge,
 * its background running from the icons straight through the system gesture
 * area to the physical bottom of the screen — no layer under it, no seam.
 * RN 0.88 enforces Android edge-to-edge (the system nav bar renders
 * transparent over the app), so the bottom inset the bar reserves is exactly
 * the gesture-indicator zone; the icons/labels sit above it via paddingBottom
 * and the FIXED content height keeps every tab identical.
 */

function CustomTabBar({ state, descriptors, insets, navigateToTab }: CustomTabBarProps) {
  const accent = useAccent();
  const videos = useLibraryStore((s) => s.videos);
  const badge = unseenBadgeLabel(videos);
  const navHiddenByTimer = useUiStore((s) => s.navHidden);
  const touchLocked = useUiStore((s) => s.touchLocked);
  // With the soft keyboard up (comments, search) the bar would show through
  // the keyboard: it steps aside until the keyboard closes.
  const keyboardOpen = useKeyboardHeight() > 0;
  // A bottom sheet (comments, speed, more) owns the bottom edge while open:
  // the capsule used to float over the sheet's input row.
  const sheetOpen = useUiStore((s) => s.activeSheet !== null);
  // The touch lock also hides the capsule: nothing may be tappable while locked.
  const navHidden = navHiddenByTimer || touchLocked;
  const onPlayer = state.routes[state.index]?.name === 'index';
  // Design phase 2: a floating capsule. Over the player it hides 3s after
  // playback starts (a touch brings it back); elsewhere it is always shown
  // and sits in the page flow so it never covers content.
  if (keyboardOpen || sheetOpen || !isNavVisible(onPlayer, navHidden)) {
    return null;
  }

  return (
    <View
      style={[styles.bar, onPlayer && styles.barOverlay, { paddingBottom: insets.bottom }]}
      pointerEvents="box-none"
    >
      <View style={styles.row}>
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const focused = state.index === index;
          const label =
            typeof options.tabBarLabel === 'string'
              ? options.tabBarLabel
              : (options.title ?? route.name);
          const iconName: IconName =
            route.name === 'index'
              ? 'play-circle'
              : route.name === 'folders'
                ? 'folder'
                : 'settings';
          const showBadge = route.name === 'index' && badge != null;
          return (
            <Pressable
              key={route.key}
              onPress={() => {
                // v6.0 — a subtle tick on every tab change (respects the
                // haptics setting); the Videos re-press refresh adds it too.
                hapticSelect();
                // v6.0 — pressing the Videos tab while ALREADY on it refreshes
                // the library and restarts the feed (user request). Pressing it
                // from another tab is a plain switch, like before.
                if (route.name === 'index' && focused) {
                  useUiStore.getState().requestVideosRefresh();
                }
                navigateToTab(route.key);
              }}
              style={({ pressed }) => [
                styles.tab,
                focused && { backgroundColor: accent },
                pressed && styles.tabPressed,
              ]}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: focused }}
            >
              {/* v6.6 — a padded icon box gives the unseen badge a CORNER to
                  sit on (start-side = the OUTER edge for the home tab in RTL)
                  instead of on top of the glyph; the badge also wears a ring
                  in the bar's fill so it reads as separate from the icon. */}
              <View style={styles.iconBox}>
                <Icon
                  name={iconName}
                  size={21}
                  color={focused ? colors.onAccent : colors.textSecondary}
                />
                {showBadge ? (
                  <View style={[styles.badge, { backgroundColor: accent }]}>
                    <Text style={styles.badgeText}>{badge}</Text>
                  </View>
                ) : null}
              </View>
              {focused ? (
                <Text style={[styles.label, { color: colors.onAccent }]} numberOfLines={1}>
                  {label}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  /** v6.8 — the DOCKED MERGED bar: one full-width surface from the tabs
   *  through the gesture zone to the screen's bottom edge (edge-to-edge),
   *  with a hairline top edge instead of the old floating pill's margins —
   *  nothing renders "under" it anymore. */
  bar: {
    alignItems: 'stretch',
    paddingTop: 0,
    // Docked: one surface from the tabs through the gesture zone to the
    // physical bottom edge, no black strip under it.
    backgroundColor: colors.surface,
  },
  /** Over the player the capsule floats on the video, no page strip. */
  barOverlay: {
    position: 'absolute',
    start: 0,
    end: 0,
    bottom: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    alignSelf: 'stretch',
    backgroundColor: colors.surface,
    paddingVertical: 6,
    paddingHorizontal: 8,
    gap: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: radius.pill,
    paddingHorizontal: 20, // +20% length only (width), height is the original 44
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  tabPressed: {
    opacity: 0.7,
  },
  label: {
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    // v6.8.2 — no font padding: the label centers on the icon's axis under
    // any font (a tall line box used to push it visibly low).
    includeFontPadding: false,
  },
  /** v6.6 — the icon's padded box: room for a corner badge that neither
   *  covers the glyph nor squeezes between the icon and its label. */
  iconBox: {
    width: 30,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    // v6.6 — moved to the OUTER top corner (start = screen-right in RTL for
    // the first tab): it used to hang off the icon's physical-left edge —
    // the LABEL side in RTL — covering the glyph and crowding the label.
    position: 'absolute',
    top: -6,
    start: -8,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    borderWidth: 2,
    borderColor: colors.surface, // v6.8 — the ring matches the docked bar's fill
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 10,
    // v6.8.2 — the pinned 12dp line box expressed RELATIVE (1.2×) so the
    // 16dp badge centers its digits under every family.
    lineHeight: 10 * 1.2,
    textAlign: 'center',
    includeFontPadding: false,
  },
});

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
      }}
      tabBar={(props) => <CustomTabBar {...props} />}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: strings.tabHome,
        }}
      />
      <Tabs.Screen
        name="folders"
        options={{
          title: strings.tabFolders,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: strings.tabSettings,
        }}
      />
    </Tabs>
  );
}
