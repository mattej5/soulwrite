import { Tabs } from 'expo-router';
import { useWindowDimensions } from 'react-native';

import { Icon, icons } from '@/components/ui';
import { breakpoints, colors, fonts, space } from '@/lib/theme';

export default function MainTabs() {
  const regular = useWindowDimensions().width >= breakpoints.regular;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarPosition: regular ? 'top' : 'bottom',
        tabBarLabelPosition: regular ? 'beside-icon' : 'below-icon',
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: regular
          ? { backgroundColor: colors.paper, borderBottomColor: colors.line, borderBottomWidth: 1, borderTopWidth: 0, paddingHorizontal: space.xl }
          : { backgroundColor: colors.paper, borderTopColor: colors.line },
        tabBarItemStyle: regular ? { maxWidth: 160 } : undefined,
        tabBarLabelStyle: { fontFamily: fonts.sansMedium, fontSize: regular ? 14 : 12, lineHeight: regular ? 20 : 14 },
        tabBarIconStyle: regular ? undefined : { height: 22 },
        sceneStyle: { backgroundColor: colors.paper },
      }}>
      <Tabs.Screen
        name="index"
        options={{ title: 'Projects', tabBarIcon: ({ color }) => <Icon name={icons.projects} size={regular ? 22 : 20} color={String(color)} /> }}
      />
      <Tabs.Screen
        name="ideas"
        options={{ title: 'Ideas', tabBarIcon: ({ color }) => <Icon name={icons.idea} size={regular ? 22 : 20} color={String(color)} /> }}
      />
      <Tabs.Screen
        name="voice"
        options={{ title: 'Voice', tabBarIcon: ({ color }) => <Icon name={icons.voice} size={regular ? 22 : 20} color={String(color)} /> }}
      />
      <Tabs.Screen
        name="account"
        options={{ title: 'Account', tabBarIcon: ({ color }) => <Icon name={icons.account} size={regular ? 22 : 20} color={String(color)} /> }}
      />
    </Tabs>
  );
}
