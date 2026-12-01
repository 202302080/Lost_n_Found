import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, Easing, Pressable, Text, View } from 'react-native'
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
  return <View accessibilityRole="progressbar" accessibilityLabel="Loading app" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f9f6f1' }}><Text style={{ color: '#205733', fontSize: 26, fontWeight: '700' }}>Found IT!</Text><Text style={{ color: '#656963', marginTop: 8 }}>Loading...</Text></View>
}
export function PostListSkeleton({ count = 3, claims = false }) {
  return <Skeleton>{Array.from({ length: count }, (_, i) => <View key={i} style={[ui.card, { padding: 12, minHeight: claims ? 110 : 128, flexDirection: 'row', alignItems: 'center', gap: 14 }]}>{!claims && <View style={[block, { width: '36%', maxWidth: 125, aspectRatio: 1 }]} />}<View style={{ flex: 1 }}>{line('72%')}{line('48%', 12)}{line('84%', 12)}{line('62%', 12)}</View></View>)}</Skeleton>
}
export function DetailSkeleton({ form = false }) {
  return <Skeleton><View style={{ paddingTop: 10 }}><View style={[block, { height: form ? 42 : 215, marginBottom: 18 }]} />{line('40%')}{line('70%', 16)}{line('94%', 16)}{line('82%', 10)}<View style={[block, { height: form ? 50 : 140, marginTop: 20 }]} /><View style={[block, { height: 48, marginTop: 18 }]} /></View></Skeleton>
}
