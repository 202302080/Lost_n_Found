import { Tabs } from 'expo-router'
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
  create: { label: 'Create', raised: true },
  notifications: { label: 'Notifications' },
  profile: { label: 'Profile' },
}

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
    {name === 'notifications' && <><Path {...shape} d="M5.5 10a6.5 6.5 0 0 1 13 0v4.1l1.5 2.6a1 1 0 0 1-.9 1.5H4.9a1 1 0 0 1-.9-1.5l1.5-2.6z" /><Path d="M9.5 20a2.8 2.8 0 0 0 5 0" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" /></>}
    {name === 'profile' && <><Circle {...shape} cx={12} cy={7.5} r={4} /><Path {...shape} d="M4.5 20a7.5 7.5 0 0 1 15 0c0 .6-.4 1-1 1h-13c-.6 0-1-.4-1-1z" /></>}
  </Svg>
}

function MainTabBar({ state, emitter, navigateToTab, unread, hidden, items }) {
  const insets = useSafeAreaInsets()
  if (hidden) return null
  return <View style={{ backgroundColor: C.card, borderTopWidth: 1, borderTopColor: '#e9e5df', paddingHorizontal: 8, paddingTop: 8, paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 8) }}>
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', alignItems: 'center', width: '100%', maxWidth: 620, alignSelf: 'center' }}>
      {state.routes.map((route, index) => {
        const item = items[route.name]
        if (!item) return null
        const focused = state.index === index
        const badge = route.name === 'notifications' && unread > 0 ? (unread > 99 ? '99+' : String(unread)) : null
        const label = badge ? `${item.label}, ${unread} unread` : item.label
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
  const { unread } = useNotifications()
  const { postActionsVisible } = usePostActions()
  const { keyboardOpen } = useKeyboardOcclusion()
  const { isAdmin } = useIsAdmin()
  const { suspended } = useAccountStatus()
  const items = suspended ? { profile: MEMBER_ITEMS.profile } : isAdmin ? ADMIN_ITEMS : MEMBER_ITEMS
  return <Tabs backBehavior={suspended ? 'none' : 'history'} tabBar={props => <MainTabBar {...props} items={items} unread={unread} hidden={postActionsVisible || keyboardOpen} />} screenOptions={{ headerShown: false }}>
    <Tabs.Screen name="feed" options={{ title: isAdmin ? 'Overview' : 'Home' }} />
    <Tabs.Screen name="claims" options={{ title: isAdmin ? 'Moderation' : 'Requests' }} />
    <Tabs.Screen name="create" options={{ title: 'Create' }} />
    <Tabs.Screen name="actions" options={{ title: 'Actions' }} />
    <Tabs.Screen name="notifications" options={{ title: isAdmin ? 'Alerts' : 'Notifications' }} />
    <Tabs.Screen name="profile" options={{ title: isAdmin ? 'Admin' : 'Profile' }} />
  </Tabs>
}
