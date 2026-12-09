import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Animated, BackHandler, Image, Platform, ScrollView, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useIsAdmin } from '../hooks/useIsAdmin'
import { footerBottomPadding } from '../lib/safeArea'
import { C, ui } from './AppUI'

const Context = createContext(null)
const prefix = '@foundit/walkthrough/v1/'
const PAGE_COUNT = 4
const goals = [
  { id: 'lost', icon: 'search-outline', title: 'I lost something', detail: 'Find an item or create a lost post' },
  { id: 'found', icon: 'cube-outline', title: 'I found something', detail: 'Help an item find its owner' },
  { id: 'browse', icon: 'compass-outline', title: 'I’m just looking', detail: 'Explore posts from the community' },
]

function WalkthroughScreen({ onFinish, isAdmin }) {
  const insets = useSafeAreaInsets()
  const { height, fontScale } = useWindowDimensions()
  const [width, setWidth] = useState(0)
  const [page, setPage] = useState(0)
  const [goal, setGoal] = useState('')
  const pager = useRef(null)
  const scrollX = useRef(new Animated.Value(0)).current
  const pageRef = useRef(0)
  const pageWidth = useRef(0)
  const targetPage = useRef(null)
  const compact = height < 650 || fontScale > 1.3
  function goTo(index) {
    const next = Math.max(0, Math.min(PAGE_COUNT - 1, index))
    pageRef.current = next
    targetPage.current = next
    setPage(next)
    pager.current?.scrollTo({ x: next * pageWidth.current, animated: true })
  }
  useEffect(() => {
    if (Platform.OS === 'web') return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (pageRef.current > 0) goTo(pageRef.current - 1)
      else onFinish()
      return true
    })
    return () => listener.remove()
  }, [onFinish])
  function layout(event) {
    const next = event.nativeEvent.layout.width
    if (!next || next === pageWidth.current) return
    pageWidth.current = next
    setWidth(next)
    requestAnimationFrame(() => {
      scrollX.setValue(pageRef.current * next)
      pager.current?.scrollTo({ x: pageRef.current * next, animated: false })
    })
  }
  function browse(type) {
    if (isAdmin) onFinish('/(dashboard)/all-posts', type ? { type } : undefined)
    else onFinish('/(dashboard)/feed', type ? { walkthroughType: type } : undefined)
  }
  function primaryAction() {
    if (goal === 'lost') browse('found')
    else if (goal === 'found') onFinish('/(dashboard)/create-post', { type: 'found' })
    else browse()
  }
  const buttonLabel = goal === 'lost' ? 'Browse found posts' : goal === 'found' ? 'Create a found post' : 'Explore posts'
  const slide = (index, content) => <View key={index} style={{ width }} accessibilityElementsHidden={page !== index} importantForAccessibility={page === index ? 'auto' : 'no-hide-descendants'}>
    <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingTop: compact ? 12 : 22, paddingBottom: 24, alignItems: 'center' }} showsVerticalScrollIndicator={false}>
      <View style={{ width: '100%', maxWidth: 560, flexGrow: 1 }}>{content}</View>
    </ScrollView>
  </View>
  const heading = (eyebrow, title, description, first = false) => <View style={{ marginTop: first ? 0 : compact ? 18 : 26 }}>
    <Text style={{ color: C.green, fontSize: 12, fontWeight: '800', letterSpacing: 1.4, textTransform: 'uppercase' }}>{eyebrow}</Text>
    <Text accessibilityRole="header" style={{ color: '#173c24', fontSize: compact ? 27 : 32, lineHeight: compact ? 34 : 39, fontWeight: '800', letterSpacing: -0.6, marginTop: 9 }}>{title}</Text>
    <Text style={{ color: '#59635a', fontSize: 16, lineHeight: 25, marginTop: 12 }}>{description}</Text>
  </View>
  return <View style={{ ...absoluteFill, backgroundColor: '#f9f6f1' }} accessibilityViewIsModal>
    <View style={{ paddingHorizontal: 20, paddingTop: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 56 }}>
      {page > 0 ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" onPress={() => goTo(page - 1)} style={{ width: 48, height: 48, justifyContent: 'center', alignItems: 'center' }}><Ionicons name="chevron-back" size={25} color={C.green} /></TouchableOpacity> : <View style={{ width: 48 }} />}
      <Text accessibilityLiveRegion="polite" style={{ color: C.muted, fontSize: 13, fontWeight: '700' }}>{page + 1} / {PAGE_COUNT}</Text>
      <TouchableOpacity accessibilityRole="button" onPress={() => onFinish()} style={{ minWidth: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center' }}><Text style={{ color: C.green, fontWeight: '700', fontSize: 15 }}>Skip</Text></TouchableOpacity>
    </View>
    <View style={{ flex: 1 }} onLayout={layout}>
      {!!width && <Animated.ScrollView ref={pager} horizontal pagingEnabled showsHorizontalScrollIndicator={false} directionalLockEnabled scrollEventThrottle={16} onScrollBeginDrag={() => { targetPage.current = null }} onScroll={Animated.event(
        [{ nativeEvent: { contentOffset: { x: scrollX } } }],
        { useNativeDriver: false, listener: event => {
          const offset = event.nativeEvent.contentOffset.x
          if (targetPage.current !== null) {
            if (Math.abs(offset - targetPage.current * pageWidth.current) < 1) targetPage.current = null
            else return
          }
          const next = Math.max(0, Math.min(PAGE_COUNT - 1, Math.round(offset / pageWidth.current)))
          if (next !== pageRef.current) { pageRef.current = next; setPage(next) }
        } }
      )}>
        {slide(0, <>
          <View style={{ height: compact ? 175 : Math.min(300, Math.max(210, height * 0.32)), borderRadius: 24, overflow: 'hidden', backgroundColor: '#195120' }}><Image source={require('../assets/img/welcome-hero.png')} accessible={false} resizeMode="cover" style={{ width: '100%', height: '100%' }} /></View>
          {heading('Welcome to Found IT!', 'Lost things can find their way home.', 'A place for the CVSU community to find belongings and help return them.')}
        </>)}
        {slide(1, <>
          <FeatureArt icon="search-outline" secondary="options-outline" label="LOST & FOUND" compact={compact} />
          {heading('Browse and post', 'Start with a search.', 'Look through lost and found posts, or create a post with the details that can help someone recognize an item.')}
          <Hint icon="sparkles-outline" text="Search and filter posts to narrow down what you’re looking for." />
        </>)}
        {slide(2, <>
          <FeatureArt icon="chatbubbles-outline" secondary="checkmark-circle-outline" label="REQUESTS & HANDOVERS" compact={compact} />
          {heading('Connect safely', 'Take the next step together.', 'Respond to a post and follow your requests and handovers as you work toward returning an item.')}
          <Hint icon="shield-checkmark-outline" text="Keep an identifying detail private so you can ask the owner to verify it." />
        </>)}
        {slide(3, <>
          {heading('Let’s get started', 'What brings you here?', 'Choose a starting point. You can always explore the rest of the app later.', true)}
          <View style={{ gap: 10, marginTop: 22 }}>
            {goals.map(item => <TouchableOpacity key={item.id} accessibilityRole="radio" accessibilityState={{ checked: goal === item.id }} onPress={() => setGoal(item.id)} style={{ minHeight: 76, borderRadius: 16, borderWidth: 1.5, borderColor: goal === item.id ? C.green : '#e0e4dc', backgroundColor: goal === item.id ? '#e8efdf' : '#fffdfa', padding: 14, flexDirection: 'row', alignItems: 'center', gap: 13 }}>
              <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: '#e8efdf', alignItems: 'center', justifyContent: 'center' }}><Ionicons name={item.icon} size={22} color={C.green} /></View>
              <View style={{ flex: 1 }}><Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>{item.title}</Text><Text style={{ color: C.muted, fontSize: 13, lineHeight: 19, marginTop: 3 }}>{item.detail}</Text></View>
              <Ionicons name={goal === item.id ? 'checkmark-circle' : 'ellipse-outline'} size={23} color={goal === item.id ? C.green : '#a9b0a6'} />
            </TouchableOpacity>)}
          </View>
          {goal === 'lost' && <TouchableOpacity accessibilityRole="button" onPress={() => onFinish('/(dashboard)/create-post', { type: 'lost' })} style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', marginTop: 10 }}><Text style={{ color: C.green, fontWeight: '700' }}>Or create a lost post</Text></TouchableOpacity>}
          {goal === 'found' && <TouchableOpacity accessibilityRole="button" onPress={() => browse()} style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', marginTop: 10 }}><Text style={{ color: C.green, fontWeight: '700' }}>Or browse posts</Text></TouchableOpacity>}
        </>)}
      </Animated.ScrollView>}
    </View>
    <View style={{ paddingHorizontal: 24, paddingTop: 12, paddingBottom: footerBottomPadding(insets.bottom), backgroundColor: '#f9f6f1' }}>
      <View style={{ width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <Text style={{ textAlign: 'center', color: C.muted, fontSize: 12, marginBottom: 10 }}>{page < PAGE_COUNT - 1 ? 'Swipe or tap Continue' : 'Choose how you would like to start'}</Text>
        <View accessible accessibilityLabel={`Page ${page + 1} of ${PAGE_COUNT}`} style={{ width: 62, height: 8, alignSelf: 'center', marginBottom: 18 }}>
          <View style={{ flexDirection: 'row', gap: 10 }}>{Array.from({ length: PAGE_COUNT }, (_, i) => <View key={i} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#c9d3c4' }}>
            <Animated.View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.green, opacity: scrollX.interpolate({ inputRange: [(i - 1) * Math.max(width, 1), i * Math.max(width, 1), (i + 1) * Math.max(width, 1)], outputRange: [0, 1, 0], extrapolate: 'clamp' }) }} />
          </View>)}</View>
        </View>
        <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: page === PAGE_COUNT - 1 && !goal }} disabled={page === PAGE_COUNT - 1 && !goal} onPress={() => page < PAGE_COUNT - 1 ? goTo(page + 1) : primaryAction()} style={[ui.button, { minHeight: 54, borderRadius: 14, opacity: page === PAGE_COUNT - 1 && !goal ? 0.5 : 1 }]}><Text style={[ui.buttonText, { fontSize: 16 }]}>{page < PAGE_COUNT - 1 ? 'Continue' : goal ? buttonLabel : 'Choose an option'}</Text></TouchableOpacity>
      </View>
    </View>
  </View>
}
const absoluteFill = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10 }
function FeatureArt({ icon, secondary, label, compact }) {
  return <View style={{ height: compact ? 175 : 245, borderRadius: 24, backgroundColor: '#e5ecd9', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
    <View style={{ width: 124, height: 124, borderRadius: 62, backgroundColor: '#cbdcbd', alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={58} color={C.green} /></View>
    <View style={{ position: 'absolute', right: '24%', top: '20%', width: 52, height: 52, borderRadius: 18, backgroundColor: '#fff8ea', alignItems: 'center', justifyContent: 'center' }}><Ionicons name={secondary} size={27} color="#bc692a" /></View>
    <Text style={{ color: '#637a5e', fontSize: 10, fontWeight: '800', letterSpacing: 1.5, marginTop: 14 }}>{label}</Text>
  </View>
}
function Hint({ icon, text }) { return <View style={{ backgroundColor: '#eaf0e4', borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 20 }}><Ionicons name={icon} size={20} color={C.green} /><Text style={{ color: '#36553b', fontSize: 14, lineHeight: 21, flex: 1 }}>{text}</Text></View> }

export function WalkthroughProvider({ userId, enabled, children }) {
  const router = useRouter()
  const { isAdmin } = useIsAdmin()
  const [active, setActive] = useState(false)
  useEffect(() => {
    let current = true
    setActive(false)
    if (!userId || !enabled) return () => { current = false }
    AsyncStorage.getItem(prefix + userId).then(value => {
      if (!current) return
      let saved = {}
      try { saved = value ? JSON.parse(value) : {} } catch (_) {}
      if (!saved.done) setActive(true)
    }).catch(() => {})
    return () => { current = false }
  }, [userId, enabled])
  async function save() {
    try { await AsyncStorage.setItem(prefix + userId, JSON.stringify({ done: true })) } catch (_) { /* Continue without blocking the user. */ }
  }
  function finish(path, params) {
    setActive(false)
    save()
    if (path) {
      const destination = params ? { pathname: path, params } : path
      if (path === '/(dashboard)/feed') router.navigate(destination)
      else router.push(destination)
    }
  }
  return <Context.Provider value={{ replay: () => setActive(true), active }}>
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }} accessibilityElementsHidden={active} importantForAccessibility={active ? 'no-hide-descendants' : 'auto'}>{children}</View>
      {active && <WalkthroughScreen onFinish={finish} isAdmin={isAdmin} />}
    </View>
  </Context.Provider>
}
export function useWalkthrough() { return useContext(Context) }
