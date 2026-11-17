import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs } from 'expo-router';
import { Icon, type IconName } from '@/ui/Icon';
import { unseenBadgeLabel, useLibraryStore } from '@/state/libraryStore';
import { useUiStore } from '@/state/uiStore';
import { hapticSelect } from '@/ui/haptics';
import { strings } from '@/ui/strings.ar';
import { useAccent, withAlpha } from '@/ui/useAccent';
import { colors, fonts, fontSizes, radius, softShadow, spacing } from '@/ui/theme';

/** The tabBar prop's first parameter, straight from Tabs itself (expo-router
 * does not re-export its BottomTabBarProps publicly). It carries state /
 * descriptors / insets / navigateToTab — everything the bar needs. */
type TabBarFn = NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>;
type CustomTabBarProps = Parameters<TabBarFn>[0];

/**
 * Tab bar — v6.2 RADICAL REDESIGN.
 *
 * v3.6 made the active tab a soft pill inside a full-width bar. v6.2 floats
 * the whole bar: it detaches from the screen edges (12dp margins, 26dp
 * radius, the signature soft shadow) and sits ABOVE the content, so the
 * reels run edge-to-edge underneath it. The active tab keeps the accent
 * pill but grows a brighter tint fill; the unseen badge rides the icon's
 * corner. Same FIXED inset-aware height as always — the bar never jumps.
 */

const BAR_CONTENT_HEIGHT = 62;

function CustomTabBar({ state, descriptors, insets, navigateToTab }: CustomTabBarProps) {
  const accent = useAccent();
  const videos = useLibraryStore((s) => s.videos);
  const badge = unseenBadgeLabel(videos);

  return (
    <View style={[styles.bar, { height: BAR_CONTENT_HEIGHT + insets.bottom }]}>
      <View style={[styles.row, { paddingBottom: insets.bottom + 10 }]}>
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const focused = state.index === index;
          const label =
            typeof options.tabBarLabel === 'string' ? options.tabBarLabel : options.title ?? route.name;
          const iconName: IconName =
            route.name === 'index' ? 'play-circle' : route.name === 'folders' ? 'folder' : 'settings';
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
                focused && { backgroundColor: withAlpha(accent, 0.2), borderColor: withAlpha(accent, 0.45) },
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
                  color={focused ? accent : colors.textSecondary}
                />
                {showBadge ? (
                  <View style={[styles.badge, { backgroundColor: accent }]}>
                    <Text style={styles.badgeText}>{badge}</Text>
                  </View>
                ) : null}
              </View>
              <Text
                style={[styles.label, { color: focused ? accent : colors.textSecondary }]}
                numberOfLines={1}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  /** v6.2 — the FLOATING pill: detached from the edges, 26dp radius, the
   *  signature soft shadow — but still IN FLOW so no screen content is
   *  ever covered (the feed's bottom overlays keep their clearance). */
  bar: {
    backgroundColor: colors.background,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginHorizontal: spacing.md,
    paddingTop: 10,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
    backgroundColor: 'rgba(14,14,20,0.94)',
    paddingHorizontal: 6,
    ...softShadow,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: radius.pill,
    marginHorizontal: 4,
    minHeight: 44,
    paddingHorizontal: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  tabPressed: {
    opacity: 0.7,
  },
  label: {
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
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
    borderColor: 'rgba(14,14,20,0.94)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 10,
    lineHeight: 12,
    textAlign: 'center',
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
