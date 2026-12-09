import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, Easing, Image, Pressable, Text, View, useWindowDimensions } from 'react-native'
import { C, ui } from './AppUI'

export function useReduceMotion() {
  const [reduced, setReduced] = useState(true)
  useEffect(() => {
    let active = true
    AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReduced(value) }).catch(() => {})
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced)
    return () => { active = false; subscription.remove() }
  }, [])
  return reduced
}

export function MotionPressable({ style, containerStyle, children, onPressIn, onPressOut, ...props }) {
  const scale = useRef(new Animated.Value(1)).current
  const reduced = useReduceMotion()
  function animate(toValue) {
    if (reduced) { scale.setValue(1); return }
    Animated.timing(scale, { toValue, duration: toValue === 1 ? 140 : 90, easing: Easing.out(Easing.quad), useNativeDriver: true }).start()
  }
  return <Animated.View style={[containerStyle, { transform: [{ scale }] }]}><Pressable {...props} style={style} onPressIn={event => { animate(0.97); onPressIn?.(event) }} onPressOut={event => { animate(1); onPressOut?.(event) }}>{children}</Pressable></Animated.View>
}

export function MotionChoice({ selected, activeColor, inactiveColor, style, children, ...props }) {
  const reduced = useReduceMotion()
  const progress = useRef(new Animated.Value(selected ? 1 : 0)).current
  useEffect(() => {
    if (reduced) { progress.setValue(selected ? 1 : 0); return }
    const animation = Animated.timing(progress, { toValue: selected ? 1 : 0, duration: 180, useNativeDriver: false })
    animation.start()
    return () => animation.stop()
  }, [selected, reduced, progress])
  const backgroundColor = progress.interpolate({ inputRange: [0, 1], outputRange: [inactiveColor, activeColor] })
  return <Animated.View style={{ flex: 1, backgroundColor, borderRadius: 12 }}><Pressable {...props} style={style}>{children}</Pressable></Animated.View>
}

export function FadeIn({ children }) {
  const reduced = useReduceMotion()
  const opacity = useRef(new Animated.Value(1)).current
  const played = useRef(false)
  useEffect(() => {
    if (reduced || played.current) return
    played.current = true
    opacity.setValue(0.65)
    const animation = Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true })
    animation.start()
    return () => { animation.stop(); opacity.setValue(1) }
  }, [reduced, opacity])
  return <Animated.View style={{ opacity }}>{children}</Animated.View>
}

function Skeleton({ children }) {
  const reduced = useReduceMotion()
  const opacity = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (reduced) { opacity.setValue(1); return }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.55, duration: 850, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 850, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]))
    loop.start()
    return () => { loop.stop(); opacity.setValue(1) }
  }, [reduced, opacity])
  return <Animated.View accessibilityRole="progressbar" accessibilityLabel="Loading content" style={{ opacity }}>{children}</Animated.View>
}
const block = { backgroundColor: '#dfe1da', borderRadius: 8 }
const line = (width, marginTop = 0) => <View style={[block, { width, height: 12, marginTop }]} />
export function StartupLoading() {
  const { width, height } = useWindowDimensions()
  const mascotSize = Math.min(width * 0.66, height * 0.38, 280)
  return <View accessibilityRole="progressbar" accessibilityLabel="Loading Found IT" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#185421', paddingHorizontal: 24 }}>
    <Image source={require('../assets/img/foundit-wordmark.png')} accessible={false} resizeMode="contain" style={{ width: Math.min(width * 0.6, 230), height: 78, marginBottom: 12 }} />
    <Image source={require('../assets/img/welcome-mascots.png')} accessible={false} resizeMode="contain" style={{ width: mascotSize, height: mascotSize }} />
    <Text style={{ color: '#fff9f1', fontSize: 14, marginTop: 24 }}>Loading...</Text>
  </View>
}
export function FeedSkeleton({ count = 2 }) {
  return <Skeleton>{Array.from({ length: count }, (_, index) => <View key={index} style={[ui.card, { padding: 0, overflow: 'hidden', marginBottom: 16 }]}>
    <View style={{ flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10 }}>
      <View style={[block, { width: 40, height: 40, borderRadius: 20 }]} />
      <View style={{ flex: 1 }}>{line('46%')}{line('28%', 7)}</View>
      <View style={[block, { width: 58, height: 24, borderRadius: 12 }]} />
    </View>
    <View style={[block, { width: '100%', aspectRatio: 1.25, borderRadius: 0 }]} />
    <View style={{ padding: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={{ flex: 1 }}>{line('60%')}</View><View style={[block, { width: 64, height: 24, borderRadius: 12 }]} /></View>
      {line('90%', 12)}{line('70%', 8)}{line('48%', 14)}{line('25%', 16)}
    </View>
  </View>)}</Skeleton>
}
export function RequestListSkeleton({ count = 4, columns = 1, gap = 14, postSpecific = false, archived = false }) {
  const columnCount = Math.max(1, Math.min(2, columns))
  const rows = Math.ceil(count / columnCount)
  return <Skeleton>{Array.from({ length: rows }, (_, row) => <View key={row} style={{ flexDirection: 'row', gap: columnCount > 1 ? gap : 0 }}>
    {Array.from({ length: columnCount }, (_, column) => <View key={column} style={{ flex: 1, minWidth: 0 }}>{row * columnCount + column < count && <View style={columnCount > 1 ? [ui.card, { padding: 14 }] : { paddingVertical: 14, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: postSpecific ? 10 : 12 }}>
        {!postSpecific && <View style={[block, { width: 21, height: 21, borderRadius: 6 }]} />}
        <View style={{ flex: 1, minWidth: 0 }}>{line(postSpecific ? '72%' : '62%')}{!postSpecific && line('36%', 8)}{(postSpecific || !archived) && <View style={{ flexDirection: 'row', gap: 6, marginTop: 7 }}><View style={[block, { width: 68, height: 23, borderRadius: 12 }]} />{!postSpecific && <View style={[block, { width: 62, height: 23, borderRadius: 12 }]} />}</View>}</View>
        <View style={[block, { width: 12, height: 19, borderRadius: 6 }]} />
      </View>
      {postSpecific && <>{line('86%', 8)}{line('60%', 7)}{line('35%', 8)}</>}
    </View>}</View>)}
  </View>)}</Skeleton>
}
export function NotificationListSkeleton({ count = 4 }) {
  return <Skeleton><View style={{ marginTop: 12, marginBottom: 6 }}>{line('20%')}</View>{Array.from({ length: count }, (_, index) => <View key={index} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 10, gap: 12, borderBottomWidth: 1, borderBottomColor: C.line }}>
    <View style={[block, { width: 20, height: 20, borderRadius: 6 }]} />
    <View style={{ flex: 1, minWidth: 0 }}>{line('56%')}{line('85%', 8)}{line('28%', 8)}</View>
  </View>)}</Skeleton>
}
export function ConversationListSkeleton({ count = 5 }) {
  return <Skeleton>{Array.from({ length: count }, (_, index) => <View key={index} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 4, gap: 12, borderBottomWidth: 1, borderBottomColor: C.line }}>
    <View style={[block, { width: 48, height: 48, borderRadius: 24 }]} />
    <View style={{ flex: 1, minWidth: 0 }}>{line('48%')}{line('36%', 8)}{line('80%', 8)}</View>
  </View>)}</Skeleton>
}
export function PostListSkeleton({ count = 3, claims = false, variant = 'post', grouped = false, columns = 1 }) {
  const kind = claims ? 'request' : variant
  const columnCount = Math.max(1, Math.min(3, columns))
  const rows = Math.ceil(count / columnCount)
  function card(index) {
    const showIcon = kind !== 'blocked' && kind !== 'request-detail'
    return <View key={index} style={[ui.card, { flexDirection: 'row', alignItems: 'center', gap: 12, padding: kind === 'post' ? 10 : 15, borderRadius: 16 }, grouped && { backgroundColor: C.group, borderColor: C.group }]}>
      {showIcon && <View style={[block, kind === 'post' ? { width: '38%', maxWidth: 138, aspectRatio: 1, borderRadius: 10 } : { width: 42, height: 42, borderRadius: 12 }]} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        {line(kind === 'request-detail' ? '75%' : '65%')}
        {kind === 'post' && <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}><View style={[block, { width: 52, height: 21 }]} /><View style={[block, { width: 56, height: 21 }]} /></View>}
        {line(kind === 'notification' || kind === 'request-detail' ? '92%' : '60%', 9)}
        {(kind === 'post' || kind === 'notification' || kind === 'request-detail') && line(kind === 'notification' ? '70%' : '55%', 9)}
        {kind === 'request-detail' && line('40%', 9)}
      </View>
      {kind === 'blocked' && <View style={[block, { width: 78, height: 42 }]} />}
    </View>
  }
  return <Skeleton>{Array.from({ length: rows }, (_, row) => <View key={row} style={{ flexDirection: 'row', gap: columnCount > 1 ? 14 : 0 }}>{Array.from({ length: columnCount }, (_, column) => { const index = row * columnCount + column; return <View key={column} style={{ flex: 1, minWidth: 0 }}>{index < count ? card(index) : null}</View> })}</View>)}</Skeleton>
}
export function DetailSkeleton({ form = false, request = false }) {
  const { width } = useWindowDimensions()
  return <Skeleton>{form ? <View><View style={{ flexDirection: 'row', gap: 10, marginBottom: 18 }}><View style={[block, { flex: 1, height: 92 }]} /><View style={[block, { flex: 1, height: 92 }]} /></View>{line('30%')}<View style={[block, { height: 105, marginTop: 10, marginBottom: 18 }]} />{[1, 2, 3].map(i => <View key={i} style={{ marginBottom: 14 }}>{line('28%')}<View style={[block, { height: 44, marginTop: 8 }]} /></View>)}</View> : request ? <View><View style={[block, { height: 102, marginBottom: 12 }]} /><View style={[block, { height: 76, marginBottom: 22 }]} />{line('45%')}<View style={[block, { height: 104, marginTop: 10, marginBottom: 22 }]} />{line('55%')}{line('90%', 12)}<View style={[block, { width: '70%', height: 75, marginTop: 16, alignSelf: 'flex-end' }]} /></View> : <View><View style={[block, { width: '100%', aspectRatio: width < 600 ? 1 : 1.4, marginBottom: 12, borderRadius: 14 }]} />{line('35%')}{line('60%', 12)}<View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: 18 }}><View style={[block, { width: 42, height: 42, borderRadius: 21 }]} /><View style={{ flex: 1 }}>{line('25%')}{line('50%', 8)}</View></View>{line('94%', 18)}{line('78%', 10)}{line('65%', 18)}{line('55%', 12)}</View>}</Skeleton>
}
export function RequestDetailSkeleton({ wide = false }) {
  const card = { backgroundColor: C.card, borderWidth: 1, borderColor: '#e9e5df', borderRadius: 16, padding: 16, marginBottom: 12 }
  return <Skeleton><View style={wide ? { flexDirection: 'row', gap: 28, alignItems: 'flex-start' } : null}>
    <View style={wide ? { flex: 1, minWidth: 0 } : null}>
      <View style={card}>{line('25%')}{line('65%', 10)}{line('30%', 10)}</View>
      <View style={card}>{line('44%')}<View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24, marginTop: 18 }}><View style={[block, { width: 30, height: 30, borderRadius: 15 }]} /><View style={[block, { height: 3, flex: 1, borderRadius: 0 }]} /><View style={[block, { width: 30, height: 30, borderRadius: 15 }]} /><View style={[block, { height: 3, flex: 1, borderRadius: 0 }]} /><View style={[block, { width: 30, height: 30, borderRadius: 15 }]} /></View><View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 }}>{line('23%')}{line('25%')}{line('23%')}</View>{line('85%', 18)}</View>
      <View style={[card, { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }]}><View style={[block, { width: 48, height: 48, borderRadius: 24 }]} /><View style={{ flex: 1 }}>{line('45%')}{line('30%', 8)}</View></View>
      <View style={{ marginTop: 12, marginBottom: 10 }}>{line('38%')}</View><View style={card}>{line('30%')}{line('90%', 10)}{line('68%', 10)}{line('35%', 10)}</View>
    </View>
    <View style={wide ? { flex: 1, minWidth: 0 } : { marginTop: 8 }}>{line('45%')}{line('90%', 14)}{line('72%', 8)}<View style={[block, { width: '70%', height: 72, marginTop: 18, borderRadius: 14 }]} /></View>
  </View></Skeleton>
}
export function ProfileSkeleton({ grouped = false, columns = 1 }) {
  return <Skeleton><View style={{ alignItems: 'center', marginBottom: 26 }}><View style={[block, { width: 96, height: 96, borderRadius: 48 }]} /><View style={[block, { width: 145, height: 16, marginTop: 12 }]} /><View style={[block, { width: 100, height: 12, marginTop: 8 }]} /></View>{line('40%')}<View style={{ height: 14 }} /><PostListSkeleton count={2} grouped={grouped} columns={columns} /></Skeleton>
}
