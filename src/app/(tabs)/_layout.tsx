import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs } from 'expo-router';
import { Icon, type IconName } from '@/ui/Icon';
import { unseenBadgeLabel, useLibraryStore } from '@/state/libraryStore';
import { useUiStore } from '@/state/uiStore';
import { hapticSelect } from '@/ui/haptics';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes, radius, withAlpha } from '@/ui/theme';

/** The tabBar prop's first parameter, straight from Tabs itself (expo-router
 *  does not re-export its BottomTabBarProps publicly). It carries state /
 *  descriptors / insets / navigateToTab — everything the bar needs. */
type TabBarFn = NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>;
type CustomTabBarProps = Parameters<TabBarFn>[0];

/**
 * Tab bar — v3.6 REDESIGN (the "main board" polish).
 *
 * A custom bar replaces the default one: same FIXED inset-aware height as
 * v2.1 (60 + bottom inset — the Reels tab never changes the inset, so the
 * bar never jumps), but the active tab now sits in a soft accent-tinted
 * PILL with its icon and label side by side, and the unseen badge rides the
 * icon's corner instead of overlapping the label. The layout stays a plain
 * row, so RN's RTL mirroring keeps الرئيسية exactly where it has always
 * been.
 */

const BAR_CONTENT_HEIGHT = 60;

function CustomTabBar({ state, descriptors, insets, navigateToTab }: CustomTabBarProps) {
  const accent = useAccent();
  const videos = useLibraryStore((s) => s.videos);
  const badge = unseenBadgeLabel(videos);

  return (
    <View style={[styles.bar, { height: BAR_CONTENT_HEIGHT + insets.bottom }]}>
      <View style={[styles.row, { paddingBottom: insets.bottom + 8 }]}>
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
                focused && { backgroundColor: withAlpha(accent, 0.16) },
                pressed && styles.tabPressed,
              ]}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: focused }}
            >
              <View>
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
  bar: {
    backgroundColor: '#0C0C10',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.07)',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingTop: 8,
    paddingHorizontal: 6,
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
  },
  tabPressed: {
    opacity: 0.7,
  },
  label: {
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
  },
  badge: {
    position: 'absolute',
    top: -5,
    left: -8,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 10,
    lineHeight: 13,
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
