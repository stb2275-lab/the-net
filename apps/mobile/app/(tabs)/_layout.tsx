import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useI18n } from '../../src/lib/i18n';
import { color } from '../../src/theme';

type Icon = React.ComponentProps<typeof Ionicons>['name'];
const icon = (name: Icon) => ({ color: c, size }: { color: unknown; size: number }) => <Ionicons name={name} color={c as string} size={size} />;

// The five primary tabs from the platform specification: Home, Social, Discover, Messages and My Business.
export default function TabsLayout() {
  const { t } = useI18n();
  return (
    <Tabs screenOptions={{
      headerShown: false,
      tabBarStyle: { backgroundColor: color.emerald950, borderTopColor: color.emerald800 },
      tabBarActiveTintColor: color.gold400, tabBarInactiveTintColor: color.ivory200,
      tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
    }}>
      <Tabs.Screen name="index" options={{ title: t.tabHome, tabBarIcon: icon('home-outline'), tabBarButtonTestID: 'tab-home' }} />
      <Tabs.Screen name="feed" options={{ title: t.tabSocial, tabBarIcon: icon('chatbubbles-outline'), tabBarButtonTestID: 'tab-social' }} />
      <Tabs.Screen name="discover" options={{ title: t.tabDiscover, tabBarIcon: icon('compass-outline'), tabBarButtonTestID: 'tab-discover' }} />
      <Tabs.Screen name="messages" options={{ title: t.tabMessages, tabBarIcon: icon('mail-outline'), tabBarButtonTestID: 'tab-messages' }} />
      <Tabs.Screen name="business" options={{ title: t.tabBusiness, tabBarIcon: icon('briefcase-outline'), tabBarButtonTestID: 'tab-business' }} />
    </Tabs>
  );
}
