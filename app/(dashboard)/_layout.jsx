import { ActivityIndicator, View, useWindowDimensions } from 'react-native'
import { Tabs, Redirect } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useUser } from '../../hooks/useUser'
import { C } from '../../components/AppUI'
import AccountLoadError from '../../components/AccountLoadError'
import { StartupLoading } from '../../components/MotionUI'

export default function DashboardLayout() {
  const { user, loading, sessionError, retrySession } = useUser()
  const insets = useSafeAreaInsets()
  const { fontScale } = useWindowDimensions()
  const bottomPadding = Math.max(insets.bottom, 8)
  const barHeight = 72 + bottomPadding + Math.ceil(Math.max(0, fontScale - 1) * 18)
  if (loading) return <StartupLoading />
  if (sessionError) return <AccountLoadError retry={retrySession} />
  if (!user) return <Redirect href="/login" />
  return <Tabs backBehavior="history" screenOptions={{ headerShown: false, tabBarActiveTintColor: C.green, tabBarInactiveTintColor: '#6f746e', tabBarHideOnKeyboard: true, tabBarStyle: { backgroundColor: C.bg, borderTopColor: C.line, height: barHeight, paddingBottom: bottomPadding, paddingTop: 6 }, tabBarIconStyle: { height: 36 }, tabBarLabelStyle: { fontSize: 12, marginBottom: 0 } }}>
    <Tabs.Screen name="feed" options={{ title: 'Home', tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? 'home' : 'home-outline'} size={23} color={color} /> }} />
    <Tabs.Screen name="create" options={{ title: 'Create', tabBarStyle: { display: 'none' }, tabBarIcon: () => <View style={{ backgroundColor: C.green, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="add" size={26} color="white" /></View> }} />
    <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? 'person' : 'person-outline'} size={23} color={color} /> }} />
    <Tabs.Screen name="request/[id]" options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' }, tabBarStyle: { display: 'none' } }} />
    <Tabs.Screen name="claims" options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' } }} />
    <Tabs.Screen name="my-posts" options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' } }} />
    <Tabs.Screen name="post-history" options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' } }} />
    <Tabs.Screen name="all-posts" options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' }, tabBarStyle: { display: 'none' } }} />
    <Tabs.Screen name="edit-profile" options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' } }} />
    <Tabs.Screen name="settings" options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' } }} />
    <Tabs.Screen name="post/[id]" options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' }, tabBarStyle: { display: 'none' } }} />
    <Tabs.Screen name="user/[id]" options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' }, tabBarStyle: { display: 'none' } }} />
    <Tabs.Screen name="edit/[id]" options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' }, tabBarStyle: { display: 'none' } }} />
  </Tabs>
}
