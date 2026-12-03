import type { SFSymbol } from 'expo-symbols';
import { Tabs } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Icon, icons, type IconName } from '@/components/ui';
import { breakpoints, colors, fonts, space } from '@/lib/theme';

// The selected tab sits on a glow pill and, on iOS, uses the filled symbol.
function TabIcon({ icon, focused, color, size }: { icon: IconName; focused: boolean; color: string; size: number }) {
  const name = focused ? { ...icon, ios: `${icon.ios}.fill` as SFSymbol } : icon;
  return (
    <View style={[styles.pill, focused && styles.pillOn]}>
      <Icon name={name} size={size} color={color} />
    </View>
  );
}

export default function MainTabs() {
  const regular = useWindowDimensions().width >= breakpoints.regular;
  const size = regular ? 22 : 20;
  const tab = (icon: IconName) =>
    function TabBarIcon({ focused, color }: { focused: boolean; color: unknown }) {
      return <TabIcon icon={icon} focused={focused} color={String(color)} size={size} />;
    };
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarPosition: regular ? 'top' : 'bottom',
        tabBarLabelPosition: regular ? 'beside-icon' : 'below-icon',
        tabBarActiveTintColor: colors.accentDeep,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: regular
          ? { backgroundColor: colors.paper, borderBottomColor: colors.line, borderBottomWidth: 1, borderTopWidth: 0, paddingHorizontal: space.xl }
          : { backgroundColor: colors.paper, borderTopColor: colors.line },
        tabBarItemStyle: regular ? { maxWidth: 160 } : undefined,
        tabBarLabelStyle: { fontFamily: fonts.sansMedium, fontSize: regular ? 14 : 12, lineHeight: regular ? 20 : 14 },
        tabBarIconStyle: regular ? { width: 48, height: 32 } : { width: 56, height: 30 },
        sceneStyle: { backgroundColor: colors.paper },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Projects', tabBarIcon: tab(icons.projects) }} />
      <Tabs.Screen name="ideas" options={{ title: 'Ideas', tabBarIcon: tab(icons.idea) }} />
      <Tabs.Screen name="voice" options={{ title: 'Voice', tabBarIcon: tab(icons.voice) }} />
      <Tabs.Screen name="account" options={{ title: 'Account', tabBarIcon: tab(icons.account) }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  pill: { minWidth: 48, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md },
  pillOn: { backgroundColor: colors.glowBg },
});
