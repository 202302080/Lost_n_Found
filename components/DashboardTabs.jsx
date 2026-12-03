import { Tabs } from 'expo-router'
import { Feather, Ionicons } from '@expo/vector-icons'
import { Platform, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { C } from './AppUI'
import { useNotifications } from '../contexts/NotificationsContext'
import { usePostActions } from '../contexts/PostActionsContext'
import { useKeyboardOcclusion } from '../hooks/useKeyboardOcclusion'

const ITEMS = {
  feed: { label: 'Home', icon: 'home-outline', selectedIcon: 'home' },
  claims: { label: 'Requests', icon: 'file-tray-full-outline', selectedIcon: 'file-tray-full' },
  create: { label: 'Create', icon: 'plus' },
  notifications: { label: 'Notifications', icon: 'notifications-outline', selectedIcon: 'notifications' },
  profile: { label: 'Profile', icon: 'person-outline', selectedIcon: 'person' },
}

function MainTabBar({ state, emitter, navigateToTab, unread, hidden }) {
  const insets = useSafeAreaInsets()
  if (hidden) return null
  return <View style={{ backgroundColor: C.card, borderTopWidth: 1, borderTopColor: '#e9e5df', paddingHorizontal: 8, paddingTop: 8, paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 8) }}>
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', alignItems: 'center', width: '100%', maxWidth: 620, alignSelf: 'center' }}>
      {state.routes.map((route, index) => {
        const item = ITEMS[route.name]
        if (!item) return null
        const focused = state.index === index
        const create = route.name === 'create'
        const badge = route.name === 'notifications' && unread > 0 ? (unread > 99 ? '99+' : String(unread)) : null
        const label = badge ? `${item.label}, ${unread} unread` : item.label
        const color = focused ? C.green : C.muted
        return <Pressable key={route.key} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: focused }} onPress={() => {
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true })
          if (!focused && !event.defaultPrevented) navigateToTab(route.key)
        }} onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })} style={{ flex: 1, minWidth: 0, minHeight: 60, alignItems: 'center', justifyContent: 'center', gap: 4 }}>
          {create ? <View style={{ width: 50, height: 50, borderRadius: 25, borderWidth: focused ? 3 : 0, borderColor: C.sage, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center' }}><Feather name="plus" size={27} color="white" /></View> : <><View style={{ width: 34, height: 28, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={focused ? item.selectedIcon : item.icon} size={23} color={color} />{badge && <View style={{ position: 'absolute', top: -7, right: -9, minWidth: 17, height: 17, paddingHorizontal: 3, borderRadius: 9, backgroundColor: '#b84230', justifyContent: 'center', alignItems: 'center' }}><Text allowFontScaling={false} style={{ color: 'white', fontSize: 10, fontWeight: '700' }}>{badge}</Text></View>}</View><Text numberOfLines={1} style={{ color, fontSize: 10, fontWeight: focused ? '700' : '500', textAlign: 'center' }}>{item.label}</Text></>}
        </Pressable>
      })}
    </View>
  </View>
}

export default function DashboardTabs() {
  const { unread } = useNotifications()
  const { postActionsVisible } = usePostActions()
  const { keyboardOpen } = useKeyboardOcclusion()
  return <Tabs backBehavior="history" tabBar={props => <MainTabBar {...props} unread={unread} hidden={postActionsVisible || keyboardOpen} />} screenOptions={{ headerShown: false }}>
    <Tabs.Screen name="feed" options={{ title: 'Home' }} />
    <Tabs.Screen name="claims" options={{ title: 'Requests' }} />
    <Tabs.Screen name="create" options={{ title: 'Create' }} />
    <Tabs.Screen name="notifications" options={{ title: 'Notifications' }} />
    <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
  </Tabs>
}
