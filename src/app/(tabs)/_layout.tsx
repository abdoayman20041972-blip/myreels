import { StyleSheet } from 'react-native';
import { Tabs } from 'expo-router';
import { Icon, type IconName } from '@/ui/Icon';
import { unseenBadgeLabel, useLibraryStore } from '@/state/libraryStore';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes } from '@/ui/theme';

/**
 * Tab bar (plan 6.3). The home tab carries a badge with the unseen-video
 * count (Phase 3) — the same pool the general feed draws from. It updates
 * live: watching a video to the end, marking one unseen, resetting the
 * watch history or a background sync all replace the videos map, which
 * this layout subscribes to.
 */
export default function TabsLayout() {
  const videos = useLibraryStore((s) => s.videos);
  const badge = unseenBadgeLabel(videos);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
        },
        tabBarLabelStyle: {
          fontFamily: fonts.semiBold,
          fontSize: fontSizes.xs,
        },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: strings.tabHome,
          tabBarIcon: ({ color, size }) => <Icon name={'play-circle' as IconName} color={color} size={size} />,
          ...(badge ? { tabBarBadge: badge, tabBarBadgeStyle: styles.badge } : {}),
        }}
      />
      <Tabs.Screen
        name="folders"
        options={{
          title: strings.tabFolders,
          tabBarIcon: ({ color, size }) => <Icon name={'folder' as IconName} color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: strings.tabSettings,
          tabBarIcon: ({ color, size }) => <Icon name={'settings' as IconName} color={color} size={size} />,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  badge: {
    backgroundColor: colors.accent,
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: 10,
    lineHeight: 16,
    minWidth: 17,
    minHeight: 17,
    paddingHorizontal: 4,
    borderRadius: 9,
    textAlign: 'center',
    overflow: 'hidden',
    marginTop: -2,
  },
});
