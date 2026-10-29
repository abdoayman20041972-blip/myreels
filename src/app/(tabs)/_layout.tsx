import { Tabs } from 'expo-router';
import { Icon, type IconName } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, fontSizes } from '@/ui/theme';

export default function TabsLayout() {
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
