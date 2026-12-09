import { useState } from 'react'
import { Tabs, usePathname, useRouter } from 'expo-router'
import { Feather } from '@expo/vector-icons'
import Svg, { Circle, Path } from 'react-native-svg'
import { Platform, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { C } from './AppUI'
import { useNotifications } from '../contexts/NotificationsContext'
import { usePostActions } from '../contexts/PostActionsContext'
import { useAccountStatus } from '../contexts/AccountStatusContext'
import { useIsAdmin } from '../hooks/useIsAdmin'
import { useKeyboardOcclusion } from '../hooks/useKeyboardOcclusion'

const MEMBER_ITEMS = {
  feed: { label: 'Home' },
  claims: { label: 'Requests' },
  messages: { label: 'Messages' },
  notifications: { label: 'Alerts', accessibilityLabel: 'Notifications' },
  profile: { label: 'Profile' },
}

// Members create posts from a floating button above the tab bar instead of a
// tab. Screens under it add CREATE_BUTTON_CLEARANCE so it never hides content.
const CREATE_BUTTON_SIZE = 56
const CREATE_BUTTON_GAP = 16
export const CREATE_BUTTON_CLEARANCE = CREATE_BUTTON_SIZE + CREATE_BUTTON_GAP * 2
const CREATE_BUTTON_ROUTES = ['/feed', '/claims', '/messages', '/notifications', '/profile']

// Administrators get the same five routes with different content. The post
// form moves to the Actions hub so the middle button can open other tools.
const ADMIN_ITEMS = {
  feed: { label: 'Overview', feather: 'grid' },
  claims: { label: 'Moderation', feather: 'shield' },
  actions: { label: 'Actions', feather: 'zap', raised: true },
  notifications: { label: 'Alerts', feather: 'bell' },
  profile: { label: 'Admin', feather: 'user-check' },
}

// Rounded outline icons use the same silhouette for the selected filled state.
function TabIcon({ name, color, filled }) {
  const interior = filled ? C.card : color
  const shape = { stroke: color, strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', fill: filled ? color : 'none' }
  return <Svg width={25} height={25} viewBox="0 0 24 24" accessible={false}>
    {name === 'feed' && <><Path {...shape} d="M3.5 10.3 10.6 4a2.1 2.1 0 0 1 2.8 0l7.1 6.3v8.2a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5z" /><Path d="M10 21v-5.5a2 2 0 0 1 4 0V21" fill="none" stroke={interior} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" /></>}
    {name === 'claims' && <><Path {...shape} d="M4.6 6.7A2.8 2.8 0 0 1 7.3 4h9.4a2.8 2.8 0 0 1 2.7 2.7l1.6 9.8a3 3 0 0 1-3 3.5H6a3 3 0 0 1-3-3.5z" /><Path d="M4 13h4.5l1.2 2h4.6l1.2-2H20M8 8h8" fill="none" stroke={interior} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" /></>}
    {name === 'messages' && <><Path {...shape} d="M6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-3.2 3.1a.5.5 0 0 1-.8-.4V17a2 2 0 0 1-2-2V6.5A2.5 2.5 0 0 1 6.5 4z" /><Path d="M8.5 9h7M8.5 12.5h4.5" fill="none" stroke={interior} strokeWidth={1.7} strokeLinecap="round" /></>}
    {name === 'notifications' && <><Path {...shape} d="M5.5 10a6.5 6.5 0 0 1 13 0v4.1l1.5 2.6a1 1 0 0 1-.9 1.5H4.9a1 1 0 0 1-.9-1.5l1.5-2.6z" /><Path d="M9.5 20a2.8 2.8 0 0 0 5 0" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" /></>}
    {name === 'profile' && <><Circle {...shape} cx={12} cy={7.5} r={4} /><Path {...shape} d="M4.5 20a7.5 7.5 0 0 1 15 0c0 .6-.4 1-1 1h-13c-.6 0-1-.4-1-1z" /></>}
  </Svg>
}

function MainTabBar({ state, emitter, navigateToTab, unread, unreadMessages, hidden, items, onHeight }) {
  const insets = useSafeAreaInsets()
  if (hidden) return null
  return <View onLayout={event => onHeight(event.nativeEvent.layout.height)} style={{ backgroundColor: C.card, borderTopWidth: 1, borderTopColor: '#e9e5df', paddingHorizontal: 8, paddingTop: 8, paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 8) }}>
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', alignItems: 'center', width: '100%', maxWidth: 620, alignSelf: 'center' }}>
      {state.routes.map((route, index) => {
        const item = items[route.name]
        if (!item) return null
        const focused = state.index === index
        const count = route.name === 'notifications' ? unread : route.name === 'messages' ? unreadMessages : 0
        const badge = count > 0 ? (count > 99 ? '99+' : String(count)) : null
        const name = item.accessibilityLabel || item.label
        const label = badge ? `${name}, ${count} unread` : name
        const color = focused ? C.green : C.muted
        return <Pressable key={route.key} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: focused }} onPress={() => {
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true })
          if (!focused && !event.defaultPrevented) navigateToTab(route.key)
        }} onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })} style={{ flex: 1, minWidth: 0, minHeight: 60, alignItems: 'center', justifyContent: 'center', gap: 4 }}>
          {item.raised ? <View style={{ width: 50, height: 50, borderRadius: 25, borderWidth: focused ? 3 : 0, borderColor: C.sage, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center' }}><Feather name={item.feather || 'plus'} size={27} color="white" /></View> : <><View style={{ width: 34, height: 28, alignItems: 'center', justifyContent: 'center' }}>{item.feather ? <Feather name={item.feather} size={23} color={color} /> : <TabIcon name={route.name} filled={focused} color={color} />}{badge && <View style={{ position: 'absolute', top: -7, right: -9, minWidth: 17, height: 17, paddingHorizontal: 3, borderRadius: 9, backgroundColor: '#b84230', justifyContent: 'center', alignItems: 'center' }}><Text allowFontScaling={false} style={{ color: 'white', fontSize: 10, fontWeight: '700' }}>{badge}</Text></View>}</View><Text numberOfLines={1} style={{ color, fontSize: 10, fontWeight: focused ? '700' : '500', textAlign: 'center' }}>{item.label}</Text></>}
        </Pressable>
      })}
    </View>
  </View>
}

export default function DashboardTabs() {
  const { unread, unreadMessages } = useNotifications()
  const { postActionsVisible } = usePostActions()
  const { keyboardOpen } = useKeyboardOcclusion()
  const { isAdmin } = useIsAdmin()
  const { suspended } = useAccountStatus()
  const router = useRouter()
  const pathname = usePathname()
  const [barHeight, setBarHeight] = useState(0)
  const items = suspended ? { profile: MEMBER_ITEMS.profile } : isAdmin ? ADMIN_ITEMS : MEMBER_ITEMS
  const hidden = postActionsVisible || keyboardOpen
  const showCreate = !suspended && !isAdmin && !hidden && barHeight > 0 && CREATE_BUTTON_ROUTES.includes(pathname.replace(/\/$/, ''))
  return <View style={{ flex: 1 }}><Tabs backBehavior={suspended ? 'none' : 'history'} tabBar={props => <MainTabBar {...props} items={items} unread={unread} unreadMessages={unreadMessages} hidden={hidden} onHeight={setBarHeight} />} screenOptions={{ headerShown: false }}>
    <Tabs.Screen name="feed" options={{ title: isAdmin ? 'Overview' : 'Home' }} />
    <Tabs.Screen name="claims" options={{ title: isAdmin ? 'Moderation' : 'Requests' }} />
    <Tabs.Screen name="create" options={{ title: 'Create' }} />
    <Tabs.Screen name="actions" options={{ title: 'Actions' }} />
    <Tabs.Screen name="messages" options={{ title: 'Messages' }} />
    <Tabs.Screen name="notifications" options={{ title: isAdmin ? 'Alerts' : 'Notifications' }} />
    <Tabs.Screen name="profile" options={{ title: isAdmin ? 'Admin' : 'Profile' }} />
  </Tabs>
  {showCreate && <Pressable accessibilityRole="button" accessibilityLabel="Create a post" onPress={() => router.push('/(dashboard)/create-post')} hitSlop={6} style={({ pressed }) => ({ position: 'absolute', right: CREATE_BUTTON_GAP, bottom: barHeight + CREATE_BUTTON_GAP, width: CREATE_BUTTON_SIZE, height: CREATE_BUTTON_SIZE, borderRadius: CREATE_BUTTON_SIZE / 2, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.96 : 1 }], elevation: 6, shadowColor: '#000', shadowOpacity: 0.22, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } })}>
    <Feather name="plus" size={28} color="white" />
  </Pressable>}
  </View>
}
