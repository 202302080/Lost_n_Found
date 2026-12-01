import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, Easing, Image, Pressable, Text, View, useWindowDimensions } from 'react-native'
import { ui } from './AppUI'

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
const block = { backgroundColor: '#e8e9e2', borderRadius: 8 }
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
export function PostListSkeleton({ count = 3, claims = false, variant = 'post' }) {
  const kind = claims ? 'request' : variant
  return <Skeleton>{Array.from({ length: count }, (_, i) => <View key={i} style={[ui.card, { padding: kind === 'post' ? 10 : 14, flexDirection: 'row', alignItems: 'center', gap: 12 }]}>{kind !== 'blocked' && <View style={[block, kind === 'post' ? { width: '38%', maxWidth: 138, aspectRatio: 1, borderRadius: 10 } : { width: 42, height: 42, borderRadius: kind === 'notification' ? 21 : 10 }]} />}<View style={{ flex: 1 }}>{line('65%')}{line('46%', 10)}{(kind === 'post' || kind === 'notification') && line('75%', 10)}{kind === 'post' && line('56%', 10)}</View>{kind === 'blocked' && <View style={[block, { width: 78, height: 42 }]} />}</View>)}</Skeleton>
}
export function DetailSkeleton({ form = false, request = false }) {
  return <Skeleton>{form ? <View><View style={{ flexDirection: 'row', gap: 10, marginBottom: 18 }}><View style={[block, { flex: 1, height: 92 }]} /><View style={[block, { flex: 1, height: 92 }]} /></View>{line('30%')}<View style={[block, { height: 105, marginTop: 10, marginBottom: 18 }]} />{[1, 2, 3].map(i => <View key={i} style={{ marginBottom: 14 }}>{line('28%')}<View style={[block, { height: 44, marginTop: 8 }]} /></View>)}</View> : request ? <View><View style={[block, { height: 102, marginBottom: 12 }]} /><View style={[block, { height: 76, marginBottom: 22 }]} />{line('45%')}<View style={[block, { height: 104, marginTop: 10, marginBottom: 22 }]} />{line('55%')}{line('90%', 12)}<View style={[block, { width: '70%', height: 75, marginTop: 16, alignSelf: 'flex-end' }]} /></View> : <View><View style={[block, { height: 220, marginBottom: 12, borderRadius: 14 }]} />{line('35%')}{line('60%', 12)}<View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: 18 }}><View style={[block, { width: 42, height: 42, borderRadius: 21 }]} /><View style={{ flex: 1 }}>{line('25%')}{line('50%', 8)}</View></View>{line('94%', 18)}{line('78%', 10)}{line('65%', 18)}{line('55%', 12)}</View>}</Skeleton>
}
export function ProfileSkeleton() {
  return <Skeleton><View style={{ alignItems: 'center', marginBottom: 26 }}><View style={[block, { width: 96, height: 96, borderRadius: 48 }]} /><View style={[block, { width: 145, height: 16, marginTop: 12 }]} /><View style={[block, { width: 100, height: 12, marginTop: 8 }]} /></View>{line('40%')}<View style={{ height: 14 }} /><PostListSkeleton count={2} /></Skeleton>
}
