import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Tabs } from 'expo-router';
import { Icon, type IconName } from '@/ui/Icon';
import { unseenBadgeLabel, useLibraryStore } from '@/state/libraryStore';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, fontSizes } from '@/ui/theme';

/**
 * Tab bar (v2.1): FIXED, inset-aware height (58 + bottom inset) so it never
 * changes size or position between tabs — the Reels tab used to hide the
 * system navigation bar, which changed the bottom inset and made the bar
 * visibly jump. The active tint and the unseen badge follow the accent color.
 */
export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const accent = useAccent();
  const videos = useLibraryStore((s) => s.videos);
  const badge = unseenBadgeLabel(videos);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: accent,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          height: 58 + insets.bottom,
          paddingTop: 6,
          paddingBottom: insets.bottom + 6,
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
          ...(badge
            ? {
                tabBarBadge: badge,
                tabBarBadgeStyle: [
                  styles.badge,
                  { backgroundColor: accent },
                ],
              }
            : {}),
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
